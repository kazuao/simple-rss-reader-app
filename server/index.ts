import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import {
  mergeSyncResults,
  readArticleCache,
  removeFeedFromCache,
  sortArticlesNewestFirst,
  upsertSingleFeedCache,
} from './cache.ts';
import { buildOpml, parseOpml } from './opml.ts';
import { discoverAndParseFeed, fetchFeedArticles } from './rss.ts';
import { readStore, updateStore } from './store.ts';
import type { Article, ArticleCacheData, Feed, FeedStatus } from './types.ts';

const PORT = Number(process.env.PORT ?? 3001);
const IS_PROD = process.env.NODE_ENV === 'production';
const DIST_DIR = path.resolve(process.cwd(), 'dist');

// Background polling configuration (30 min interval, checked every 1 min for macOS sleep wake)
const POLL_INTERVAL_MS = 30 * 60 * 1000;
const SCHEDULER_TICK_MS = 60 * 1000;
const RECENT_SYNC_MS = 60 * 1000;

let inFlightSync: Promise<ArticleCacheData> | null = null;
let lastSyncAtMs = 0;

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function readJsonBody<T>(req: http.IncomingMessage, maxBytes = 2 * 1024 * 1024): Promise<T> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new Error('リクエストサイズが大きすぎます');
    }
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString('utf-8').trim();
  if (!text) return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error('JSONの解析に失敗しました');
  }
}

async function syncAllFeeds(reason: string): Promise<ArticleCacheData> {
  if (inFlightSync) {
    return inFlightSync;
  }

  const run = (async () => {
    const store = await readStore();
    const fetchedAt = new Date().toISOString();

    if (store.feeds.length === 0) {
      const emptyCache = await mergeSyncResults([], [], fetchedAt);
      lastSyncAtMs = Date.now();
      return emptyCache;
    }

    const settled = await Promise.allSettled(
      store.feeds.map(async (feed) => {
        const items = await fetchFeedArticles(feed);
        return { feed, items };
      })
    );

    const outcomes = settled.map((res, index) => {
      const feed = store.feeds[index];
      if (res.status === 'fulfilled') {
        return { feed, ok: true as const, items: res.value.items };
      }
      const message = res.reason instanceof Error ? res.reason.message : '取得に失敗しました';
      return { feed, ok: false as const, error: message };
    });

    const cache = await mergeSyncResults(store.feeds, outcomes, fetchedAt);
    lastSyncAtMs = Date.now();
    const failedCount = cache.feedStatuses.filter((s) => !s.ok).length;
    console.log(
      `[RSS Sync:${reason}] feeds=${store.feeds.length}, cachedArticles=${cache.articles.length}, failed=${failedCount}`
    );
    return cache;
  })();

  inFlightSync = run;
  try {
    return await run;
  } finally {
    inFlightSync = null;
  }
}

async function handleApi(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<void> {
  const method = req.method ?? 'GET';
  const pathname = url.pathname;

  // GET /api/state
  if (method === 'GET' && pathname === '/api/state') {
    const store = await readStore();
    sendJson(res, 200, store);
    return;
  }

  // GET /api/articles
  if (method === 'GET' && pathname === '/api/articles') {
    const forceRefresh = url.searchParams.get('refresh') === '1';
    const store = await readStore();
    let cache = await readArticleCache();

    const cachedTime = cache.fetchedAt ? Date.parse(cache.fetchedAt) : 0;
    const isStale = !cachedTime || Date.now() - cachedTime >= RECENT_SYNC_MS;
    const hasMissingFeedStatus = store.feeds.some(
      (f) => !cache.feedStatuses.some((s) => s.feedId === f.id)
    );

    if (forceRefresh || isStale || hasMissingFeedStatus) {
      cache = await syncAllFeeds(forceRefresh ? 'manual' : 'page-load');
    }

    const activeFeedIds = new Set(store.feeds.map((f) => f.id));
    sendJson(res, 200, {
      feeds: store.feeds,
      readIds: store.readIds,
      articles: cache.articles.filter((a) => activeFeedIds.has(a.feedId)),
      feedStatuses: cache.feedStatuses.filter((s) => activeFeedIds.has(s.feedId)),
      fetchedAt: cache.fetchedAt ?? new Date().toISOString(),
    });
    return;
  }

  // POST /api/feeds
  if (method === 'POST' && pathname === '/api/feeds') {
    const body = await readJsonBody<{ url?: string }>(req);
    if (!body.url || typeof body.url !== 'string') {
      sendJson(res, 400, { error: 'URLを入力してください' });
      return;
    }

    const parsed = await discoverAndParseFeed(body.url);

    const { result } = await updateStore((data) => {
      const existing = data.feeds.find(
        (f) => f.feedUrl.toLowerCase() === parsed.feedUrl.toLowerCase()
      );
      if (existing) {
        return { duplicate: true as const, feed: existing };
      }
      const newFeed: Feed = {
        id: crypto.randomUUID(),
        title: parsed.title,
        feedUrl: parsed.feedUrl,
        siteUrl: parsed.siteUrl,
        addedAt: new Date().toISOString(),
      };
      data.feeds.push(newFeed);
      return { duplicate: false as const, feed: newFeed };
    });

    if (result.duplicate) {
      sendJson(res, 409, { error: `「${result.feed.title}」はすでに登録されています` });
      return;
    }

    const articles: Article[] = sortArticlesNewestFirst(
      parsed.items.map((item) => ({
        ...item,
        feedId: result.feed.id,
        feedTitle: result.feed.title,
      }))
    );

    const merged = await upsertSingleFeedCache(result.feed, articles, {
      feedId: result.feed.id,
      ok: true,
      itemCount: articles.length,
    });

    sendJson(res, 201, {
      feed: result.feed,
      articles: merged,
    });
    return;
  }

  // POST /api/feeds/restore (Undo deletion)
  if (method === 'POST' && pathname === '/api/feeds/restore') {
    const body = await readJsonBody<{ feed?: Feed; index?: number; articles?: Article[] }>(req);
    const feed = body.feed;
    if (!feed || typeof feed.id !== 'string' || typeof feed.feedUrl !== 'string') {
      sendJson(res, 400, { error: '復元データが不正です' });
      return;
    }

    const { result } = await updateStore((data) => {
      const exists = data.feeds.some(
        (f) => f.id === feed.id || f.feedUrl.toLowerCase() === feed.feedUrl.toLowerCase()
      );
      if (!exists) {
        const idx =
          typeof body.index === 'number' && body.index >= 0 && body.index <= data.feeds.length
            ? body.index
            : data.feeds.length;
        data.feeds.splice(idx, 0, feed);
      }
      return data.feeds;
    });

    const restoredHistory = Array.isArray(body.articles)
      ? body.articles.filter((a): a is Article => Boolean(a) && a.feedId === feed.id)
      : [];

    let liveArticles: Article[] = [];
    let status: FeedStatus = { feedId: feed.id, ok: true, itemCount: 0 };
    try {
      liveArticles = await fetchFeedArticles(feed);
      status = { feedId: feed.id, ok: true, itemCount: liveArticles.length };
    } catch (err: unknown) {
      status = {
        feedId: feed.id,
        ok: false,
        error: err instanceof Error ? err.message : '取得に失敗しました',
        itemCount: 0,
      };
    }

    const merged = await upsertSingleFeedCache(
      feed,
      [...restoredHistory, ...liveArticles],
      status
    );

    sendJson(res, 200, {
      feed,
      feeds: result,
      articles: merged,
      status: { ...status, itemCount: merged.length },
    });
    return;
  }

  // DELETE /api/feeds/:id
  const deleteMatch = /^\/api\/feeds\/([^/]+)$/.exec(pathname);
  if (method === 'DELETE' && deleteMatch) {
    const id = decodeURIComponent(deleteMatch[1]);
    const { result } = await updateStore((data) => {
      const index = data.feeds.findIndex((f) => f.id === id);
      if (index === -1) return null;
      const [removed] = data.feeds.splice(index, 1);
      return { removed, index };
    });

    if (!result) {
      sendJson(res, 404, { error: '指定されたサイトが見つかりません' });
      return;
    }

    await removeFeedFromCache(id);
    sendJson(res, 200, { deleted: result.removed, index: result.index });
    return;
  }

  // POST /api/read
  if (method === 'POST' && pathname === '/api/read') {
    const body = await readJsonBody<{ articleIds?: string[]; read?: boolean }>(req);
    if (!Array.isArray(body.articleIds) || typeof body.read !== 'boolean') {
      sendJson(res, 400, { error: 'パラメータが不正です' });
      return;
    }

    const validIds = body.articleIds.filter((id): id is string => typeof id === 'string' && id.length > 0);
    const { result } = await updateStore((data) => {
      const set = new Set(data.readIds);
      const changedIds: string[] = [];
      for (const id of validIds) {
        if (body.read) {
          if (!set.has(id)) {
            set.add(id);
            changedIds.push(id);
          }
        } else {
          if (set.has(id)) {
            set.delete(id);
            changedIds.push(id);
          }
        }
      }
      data.readIds = Array.from(set);
      return { readIds: data.readIds, changedIds };
    });

    sendJson(res, 200, result);
    return;
  }

  // GET /api/opml/export
  if (method === 'GET' && pathname === '/api/opml/export') {
    const store = await readStore();
    const xml = buildOpml(store.feeds);
    res.writeHead(200, {
      'Content-Type': 'text/xml; charset=utf-8',
      'Content-Disposition': 'attachment; filename="simple-rss-reader-feeds.opml"',
      'Cache-Control': 'no-store',
    });
    res.end(xml);
    return;
  }

  // POST /api/opml/import
  if (method === 'POST' && pathname === '/api/opml/import') {
    const body = await readJsonBody<{ xml?: string }>(req);
    if (!body.xml || typeof body.xml !== 'string') {
      sendJson(res, 400, { error: 'OPMLファイルの内容が空です' });
      return;
    }

    const entries = parseOpml(body.xml);
    if (entries.length === 0) {
      sendJson(res, 400, { error: 'インポートできるRSSフィードが見つかりませんでした' });
      return;
    }

    const { result } = await updateStore((data) => {
      const existingSet = new Set(data.feeds.map((f) => f.feedUrl.toLowerCase()));
      const added: Feed[] = [];
      let skipped = 0;

      for (const entry of entries) {
        const key = entry.feedUrl.toLowerCase();
        if (existingSet.has(key)) {
          skipped += 1;
          continue;
        }
        existingSet.add(key);
        const feed: Feed = {
          id: crypto.randomUUID(),
          title: entry.title,
          feedUrl: entry.feedUrl,
          siteUrl: entry.siteUrl,
          addedAt: new Date().toISOString(),
        };
        data.feeds.push(feed);
        added.push(feed);
      }

      return { added, skipped, feeds: data.feeds };
    });

    sendJson(res, 200, result);
    return;
  }

  sendJson(res, 404, { error: 'APIエンドポイントが見つかりません' });
}

async function serveStatic(res: http.ServerResponse, pathname: string): Promise<void> {
  const safePath = path.normalize(pathname === '/' ? '/index.html' : pathname).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(DIST_DIR, safePath);
  if (!filePath.startsWith(DIST_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  try {
    const stat = await fs.stat(filePath);
    if (stat.isDirectory()) {
      filePath = path.join(filePath, 'index.html');
    }
    const content = await fs.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream' });
    res.end(content);
  } catch {
    // SPA fallback
    try {
      const indexHtml = await fs.readFile(path.join(DIST_DIR, 'index.html'));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(indexHtml);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
    }
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
      return;
    }
    if (IS_PROD) {
      await serveStatic(res, url.pathname);
      return;
    }
    sendJson(res, 404, { error: 'Use Vite dev server on http://localhost:5173' });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'サーバーエラーが発生しました';
    if (!res.headersSent) {
      sendJson(res, 400, { error: message });
    }
  }
});

function startBackgroundPoller(): void {
  // Initialize lastSyncAt from persisted cache and kick off an initial sync if needed
  readArticleCache()
    .then((cache) => {
      lastSyncAtMs = cache.fetchedAt ? Date.parse(cache.fetchedAt) || 0 : 0;
      if (!lastSyncAtMs || Date.now() - lastSyncAtMs >= POLL_INTERVAL_MS) {
        setTimeout(() => {
          void syncAllFeeds('startup').catch((err) => {
            console.error('[RSS Sync:startup] failed:', err);
          });
        }, 1500);
      }
    })
    .catch((err) => {
      console.error('[RSS Cache] failed to read on startup:', err);
    });

  // Check every minute so waking from macOS sleep triggers a sync promptly when >= 30 min elapsed
  const timer = setInterval(() => {
    if (Date.now() - lastSyncAtMs >= POLL_INTERVAL_MS) {
      void syncAllFeeds('scheduled').catch((err) => {
        console.error('[RSS Sync:scheduled] failed:', err);
      });
    }
  }, SCHEDULER_TICK_MS);
  timer.unref();
}

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[RSS API] listening on http://127.0.0.1:${PORT}`);
  startBackgroundPoller();
});
