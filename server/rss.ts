import crypto from 'node:crypto';
import { XMLParser } from 'fast-xml-parser';
import type { Article, Feed } from './types.ts';

const FETCH_TIMEOUT_MS = 10_000;
const USER_AGENT =
  'SimpleRSSReader/1.0 (+https://localhost; RSS/Atom Feed Aggregator)';

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  trimValues: true,
  parseTagValue: false,
  processEntities: false,
});

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
};

export function normalizeHttpUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('URLを入力してください');
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error('有効なURL形式ではありません');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('http:// または https:// のURLのみ対応しています');
  }
  return parsed.toString();
}

export function sanitizeLinkUrl(raw: string | undefined, baseUrl: string): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = decodeHtmlEntities(raw).trim();
  if (!trimmed) return '';
  try {
    const resolved = new URL(trimmed, baseUrl);
    if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
      return resolved.toString();
    }
  } catch {
    return '';
  }
  return '';
}

function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
  });
}

function stripHtml(html: string): string {
  const unescaped = decodeHtmlEntities(html);
  const withoutScripts = unescaped
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
  const plain = withoutScripts.replace(/<[^>]+>/g, ' ');
  return decodeHtmlEntities(plain).replace(/\s+/g, ' ').trim();
}

function truncateSnippet(text: string, maxLen = 220): string {
  if (!text) return '';
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1).trimEnd()}…`;
}

function asArray<T>(val: T | T[] | undefined | null): T[] {
  if (val === undefined || val === null) return [];
  return Array.isArray(val) ? val : [val];
}

function extractText(val: unknown): string {
  if (val === undefined || val === null) return '';
  if (typeof val === 'string' || typeof val === 'number') return String(val).trim();
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (typeof obj['#text'] === 'string' || typeof obj['#text'] === 'number') {
      return String(obj['#text']).trim();
    }
    if (typeof obj['#cdata'] === 'string') {
      return obj['#cdata'].trim();
    }
  }
  return '';
}

function extractAtomLink(links: unknown, baseUrl: string): string {
  const list = asArray(links);
  for (const item of list) {
    if (typeof item === 'string') {
      const safe = sanitizeLinkUrl(item, baseUrl);
      if (safe) return safe;
    } else if (item && typeof item === 'object') {
      const rec = item as Record<string, unknown>;
      const rel = String(rec['@_rel'] ?? 'alternate').toLowerCase();
      const href = typeof rec['@_href'] === 'string' ? rec['@_href'] : '';
      if (rel === 'alternate' && href) {
        const safe = sanitizeLinkUrl(href, baseUrl);
        if (safe) return safe;
      }
    }
  }
  for (const item of list) {
    if (item && typeof item === 'object') {
      const rec = item as Record<string, unknown>;
      const href = typeof rec['@_href'] === 'string' ? rec['@_href'] : '';
      const safe = sanitizeLinkUrl(href, baseUrl);
      if (safe) return safe;
    }
  }
  return '';
}

function parseDateIso(raw: string): string | null {
  if (!raw) return null;
  const parsed = Date.parse(raw);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).toISOString();
}

function makeStableArticleId(feedId: string, guid: string, link: string, title: string, publishedAt: string | null): string {
  const cleanGuid = decodeHtmlEntities(guid).trim();
  const key = cleanGuid || link.trim() || `${feedId}::${title.trim()}::${publishedAt ?? ''}`;
  if (key.length <= 240) return key;
  return `hash:${crypto.createHash('sha256').update(key).digest('hex')}`;
}

export interface ParsedFeedResult {
  title: string;
  siteUrl: string;
  feedUrl: string;
  items: Omit<Article, 'feedId' | 'feedTitle'>[];
}

export function parseFeedXml(xmlText: string, feedUrl: string): ParsedFeedResult | null {
  let doc: Record<string, unknown>;
  try {
    doc = xmlParser.parse(xmlText) as Record<string, unknown>;
  } catch {
    return null;
  }

  // RSS 2.0
  const rss = doc.rss as Record<string, unknown> | undefined;
  if (rss && rss.channel && typeof rss.channel === 'object') {
    const channel = rss.channel as Record<string, unknown>;
    const title = stripHtml(extractText(channel.title)) || new URL(feedUrl).hostname;
    const siteUrl = sanitizeLinkUrl(extractText(channel.link), feedUrl) || new URL(feedUrl).origin;
    const rawItems = asArray(channel.item);

    const items = rawItems
      .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
      .map((item) => {
        const itemTitle = stripHtml(extractText(item.title)) || '(無題)';
        const link = sanitizeLinkUrl(extractText(item.link), siteUrl);
        const guid = extractText(item.guid);
        const rawSummary =
          extractText(item.description) ||
          extractText(item['content:encoded']) ||
          extractText(item.summary);
        const snippet = truncateSnippet(stripHtml(rawSummary));
        const publishedAt = parseDateIso(
          extractText(item.pubDate) || extractText(item['dc:date']) || extractText(item.date)
        );
        return {
          id: makeStableArticleId(feedUrl, guid, link, itemTitle, publishedAt),
          title: itemTitle,
          link,
          snippet,
          publishedAt,
        };
      })
      .filter((item) => Boolean(item.link || item.title));

    return { title, siteUrl, feedUrl, items };
  }

  // Atom
  const atomFeed = doc.feed as Record<string, unknown> | undefined;
  if (atomFeed && typeof atomFeed === 'object') {
    const title = stripHtml(extractText(atomFeed.title)) || new URL(feedUrl).hostname;
    const siteUrl = extractAtomLink(atomFeed.link, feedUrl) || new URL(feedUrl).origin;
    const entries = asArray(atomFeed.entry);

    const items = entries
      .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object')
      .map((entry) => {
        const entryTitle = stripHtml(extractText(entry.title)) || '(無題)';
        const link = extractAtomLink(entry.link, siteUrl);
        const guid = extractText(entry.id);
        const rawSummary = extractText(entry.summary) || extractText(entry.content);
        const snippet = truncateSnippet(stripHtml(rawSummary));
        const publishedAt = parseDateIso(
          extractText(entry.published) || extractText(entry.updated)
        );
        return {
          id: makeStableArticleId(feedUrl, guid, link, entryTitle, publishedAt),
          title: entryTitle,
          link,
          snippet,
          publishedAt,
        };
      })
      .filter((item) => Boolean(item.link || item.title));

    return { title, siteUrl, feedUrl, items };
  }

  // RSS 1.0 / RDF
  const rdf = (doc['rdf:RDF'] ?? doc.RDF) as Record<string, unknown> | undefined;
  if (rdf && typeof rdf === 'object') {
    const channel = (rdf.channel ?? {}) as Record<string, unknown>;
    const title = stripHtml(extractText(channel.title)) || new URL(feedUrl).hostname;
    const siteUrl = sanitizeLinkUrl(extractText(channel.link), feedUrl) || new URL(feedUrl).origin;
    const rawItems = asArray(rdf.item);

    const items = rawItems
      .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
      .map((item) => {
        const itemTitle = stripHtml(extractText(item.title)) || '(無題)';
        const link = sanitizeLinkUrl(extractText(item.link), siteUrl);
        const guid = String(item['@_rdf:about'] ?? '');
        const rawSummary = extractText(item.description) || extractText(item['content:encoded']);
        const snippet = truncateSnippet(stripHtml(rawSummary));
        const publishedAt = parseDateIso(
          extractText(item['dc:date']) || extractText(item.pubDate)
        );
        return {
          id: makeStableArticleId(feedUrl, guid, link, itemTitle, publishedAt),
          title: itemTitle,
          link,
          snippet,
          publishedAt,
        };
      })
      .filter((item) => Boolean(item.link || item.title));

    return { title, siteUrl, feedUrl, items };
  }

  return null;
}

async function fetchText(
  url: string,
  timeoutMs = FETCH_TIMEOUT_MS
): Promise<{ text: string; finalUrl: string; contentType: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': USER_AGENT,
        Accept:
          'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, text/html;q=0.8, */*;q=0.5',
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} (${res.statusText || 'Error'})`);
    }
    const text = await res.text();
    return {
      text,
      finalUrl: res.url || url,
      contentType: (res.headers.get('content-type') ?? '').toLowerCase(),
    };
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('タイムアウトしました');
    }
    throw err instanceof Error ? err : new Error('取得に失敗しました');
  } finally {
    clearTimeout(timer);
  }
}

function discoverFeedLinksFromHtml(html: string, baseUrl: string): string[] {
  const candidates: string[] = [];
  const linkTagRegex = /<link\b[^>]*>/gi;
  let match: RegExpExecArray | null;

  while ((match = linkTagRegex.exec(html)) !== null) {
    const tag = match[0];
    const relMatch = /\brel\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
    const typeMatch = /\btype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
    const hrefMatch = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);

    const rel = (relMatch?.[1] ?? relMatch?.[2] ?? relMatch?.[3] ?? '').toLowerCase();
    const type = (typeMatch?.[1] ?? typeMatch?.[2] ?? typeMatch?.[3] ?? '').toLowerCase();
    const href = decodeHtmlEntities(hrefMatch?.[1] ?? hrefMatch?.[2] ?? hrefMatch?.[3] ?? '');

    if (!href) continue;
    const isAlternate = rel.split(/\s+/).includes('alternate');
    const isFeedMime =
      type.includes('application/rss+xml') ||
      type.includes('application/atom+xml') ||
      type.includes('application/feed+json') === false &&
        (type === 'application/xml' || type === 'text/xml');

    if (isAlternate && isFeedMime) {
      const resolved = sanitizeLinkUrl(href, baseUrl);
      if (resolved && !candidates.includes(resolved)) {
        candidates.push(resolved);
      }
    }
  }

  return candidates;
}

export async function discoverAndParseFeed(inputUrl: string): Promise<ParsedFeedResult> {
  const normalized = normalizeHttpUrl(inputUrl);
  const initial = await fetchText(normalized);

  // 1. Direct RSS / Atom check
  const direct = parseFeedXml(initial.text, initial.finalUrl);
  if (direct) {
    return direct;
  }

  // 2. HTML <link rel="alternate"> auto-discovery
  const discoveredLinks = discoverFeedLinksFromHtml(initial.text, initial.finalUrl);
  for (const candidateUrl of discoveredLinks) {
    try {
      const res = await fetchText(candidateUrl, 8_000);
      const parsed = parseFeedXml(res.text, res.finalUrl);
      if (parsed) return parsed;
    } catch {
      // Try next candidate
    }
  }

  // 3. Common feed paths fallback on same origin
  const origin = new URL(initial.finalUrl).origin;
  const fallbackPaths = ['/feed', '/rss', '/rss.xml', '/atom.xml', '/feed.xml', '/index.xml'];
  for (const p of fallbackPaths) {
    const candidateUrl = `${origin}${p}`;
    if (candidateUrl === initial.finalUrl || discoveredLinks.includes(candidateUrl)) continue;
    try {
      const res = await fetchText(candidateUrl, 4_500);
      const parsed = parseFeedXml(res.text, res.finalUrl);
      if (parsed) return parsed;
    } catch {
      // Try next path
    }
  }

  throw new Error('このURLからRSS/Atomフィードを検出できませんでした');
}

export async function fetchFeedArticles(feed: Feed): Promise<Article[]> {
  const res = await fetchText(feed.feedUrl);
  const parsed = parseFeedXml(res.text, feed.feedUrl);
  if (!parsed) {
    throw new Error('RSS/Atom形式の解析に失敗しました');
  }
  return parsed.items.map((item) => ({
    ...item,
    feedId: feed.id,
    feedTitle: feed.title,
  }));
}
