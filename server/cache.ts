import fs from 'node:fs/promises';
import path from 'node:path';
import type { Article, ArticleCacheData, Feed, FeedStatus } from './types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const CACHE_PATH = path.join(DATA_DIR, 'articles.json');
const MAX_ARTICLES_PER_FEED = 300;

let writeQueue: Promise<void> = Promise.resolve();

export function sortArticlesNewestFirst(articles: Article[]): Article[] {
  return articles.sort((a, b) => {
    const ta = a.publishedAt ? Date.parse(a.publishedAt) : 0;
    const tb = b.publishedAt ? Date.parse(b.publishedAt) : 0;
    if (tb !== ta) return tb - ta;
    return a.title.localeCompare(b.title, 'ja');
  });
}

function sanitizeCache(raw: unknown): ArticleCacheData {
  if (!raw || typeof raw !== 'object') {
    return { articles: [], feedStatuses: [], fetchedAt: null };
  }
  const obj = raw as Record<string, unknown>;
  const articles = Array.isArray(obj.articles)
    ? obj.articles.filter(
        (a): a is Article =>
          Boolean(a) &&
          typeof a === 'object' &&
          typeof (a as Article).id === 'string' &&
          typeof (a as Article).feedId === 'string' &&
          typeof (a as Article).title === 'string'
      )
    : [];
  const feedStatuses = Array.isArray(obj.feedStatuses)
    ? obj.feedStatuses.filter(
        (s): s is FeedStatus =>
          Boolean(s) &&
          typeof s === 'object' &&
          typeof (s as FeedStatus).feedId === 'string' &&
          typeof (s as FeedStatus).ok === 'boolean'
      )
    : [];
  const fetchedAt = typeof obj.fetchedAt === 'string' ? obj.fetchedAt : null;
  return { articles, feedStatuses, fetchedAt };
}

export async function readArticleCache(): Promise<ArticleCacheData> {
  try {
    const raw = await fs.readFile(CACHE_PATH, 'utf-8');
    return sanitizeCache(JSON.parse(raw));
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
      return { articles: [], feedStatuses: [], fetchedAt: null };
    }
    throw err;
  }
}

async function updateArticleCache<T>(
  updater: (cache: ArticleCacheData) => T | Promise<T>
): Promise<{ result: T; cache: ArticleCacheData }> {
  let output!: { result: T; cache: ArticleCacheData };

  const run = async () => {
    const cache = await readArticleCache();
    const result = await updater(cache);
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmpPath = `${CACHE_PATH}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(cache, null, 2) + '\n', 'utf-8');
    await fs.rename(tmpPath, CACHE_PATH);
    output = { result, cache };
  };

  const next = writeQueue.then(run, run);
  writeQueue = next.then(
    () => undefined,
    () => undefined
  );
  await next;
  return output;
}

export function mergeFeedArticles(
  existingForFeed: Article[],
  incomingForFeed: Article[],
  feedTitle: string,
  maxPerFeed = MAX_ARTICLES_PER_FEED
): Article[] {
  const byId = new Map<string, Article>();
  for (const item of existingForFeed) {
    byId.set(item.id, { ...item, feedTitle });
  }
  for (const item of incomingForFeed) {
    byId.set(item.id, { ...item, feedTitle });
  }

  const merged = sortArticlesNewestFirst(Array.from(byId.values()));
  const limit = Math.max(maxPerFeed, incomingForFeed.length);
  return merged.slice(0, limit);
}

export async function mergeSyncResults(
  activeFeeds: Feed[],
  results: Array<{ feed: Feed; ok: true; items: Article[] } | { feed: Feed; ok: false; error: string }>,
  fetchedAt: string
): Promise<ArticleCacheData> {
  const { cache } = await updateArticleCache((data) => {
    const existingByFeed = new Map<string, Article[]>();
    for (const article of data.articles) {
      const list = existingByFeed.get(article.feedId);
      if (list) list.push(article);
      else existingByFeed.set(article.feedId, [article]);
    }

    const resultByFeed = new Map(results.map((r) => [r.feed.id, r]));
    const nextArticles: Article[] = [];
    const nextStatuses: FeedStatus[] = [];

    for (const feed of activeFeeds) {
      const existing = existingByFeed.get(feed.id) ?? [];
      const res = resultByFeed.get(feed.id);
      if (res && res.ok) {
        const merged = mergeFeedArticles(existing, res.items, feed.title);
        nextArticles.push(...merged);
        nextStatuses.push({
          feedId: feed.id,
          ok: true,
          itemCount: merged.length,
        });
      } else {
        // Keep previously cached articles intact on temporary fetch error
        const preserved = sortArticlesNewestFirst(
          existing.map((a) => ({ ...a, feedTitle: feed.title }))
        );
        nextArticles.push(...preserved);
        nextStatuses.push({
          feedId: feed.id,
          ok: false,
          error: res && !res.ok ? res.error : '取得に失敗しました',
          itemCount: preserved.length,
        });
      }
    }

    data.articles = sortArticlesNewestFirst(nextArticles);
    data.feedStatuses = nextStatuses;
    data.fetchedAt = fetchedAt;
  });

  return cache;
}

export async function upsertSingleFeedCache(
  feed: Feed,
  incomingArticles: Article[],
  status: FeedStatus
): Promise<Article[]> {
  const { result } = await updateArticleCache((data) => {
    const existingForFeed = data.articles.filter((a) => a.feedId === feed.id);
    const otherArticles = data.articles.filter((a) => a.feedId !== feed.id);
    const mergedForFeed = mergeFeedArticles(existingForFeed, incomingArticles, feed.title);

    data.articles = sortArticlesNewestFirst([...otherArticles, ...mergedForFeed]);
    data.feedStatuses = [
      ...data.feedStatuses.filter((s) => s.feedId !== feed.id),
      { ...status, itemCount: mergedForFeed.length },
    ];
    data.fetchedAt = new Date().toISOString();
    return mergedForFeed;
  });

  return result;
}

export async function removeFeedFromCache(feedId: string): Promise<Article[]> {
  const { result } = await updateArticleCache((data) => {
    const removed = data.articles.filter((a) => a.feedId === feedId);
    data.articles = data.articles.filter((a) => a.feedId !== feedId);
    data.feedStatuses = data.feedStatuses.filter((s) => s.feedId !== feedId);
    return removed;
  });
  return result;
}
