import type { Article, ArticlesResponse, Feed, FeedStatus } from './types';

async function parseResponse<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const message =
      typeof data.error === 'string' && data.error
        ? data.error
        : `通信エラーが発生しました (${res.status})`;
    throw new Error(message);
  }
  return data as T;
}

export async function fetchArticles(forceRefresh = false): Promise<ArticlesResponse> {
  const endpoint = forceRefresh ? '/api/articles?refresh=1' : '/api/articles';
  const res = await fetch(endpoint);
  return parseResponse<ArticlesResponse>(res);
}

export async function addFeed(url: string): Promise<{ feed: Feed; articles: Article[] }> {
  const res = await fetch('/api/feeds', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });
  return parseResponse<{ feed: Feed; articles: Article[] }>(res);
}

export async function deleteFeed(id: string): Promise<{ deleted: Feed; index: number }> {
  const res = await fetch(`/api/feeds/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  return parseResponse<{ deleted: Feed; index: number }>(res);
}

export async function restoreFeed(
  feed: Feed,
  index: number,
  articles?: Article[]
): Promise<{ feed: Feed; feeds: Feed[]; articles: Article[]; status: FeedStatus }> {
  const res = await fetch('/api/feeds/restore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ feed, index, articles }),
  });
  return parseResponse<{ feed: Feed; feeds: Feed[]; articles: Article[]; status: FeedStatus }>(res);
}

export async function setArticlesRead(
  articleIds: string[],
  read: boolean
): Promise<{ readIds: string[]; changedIds: string[] }> {
  const res = await fetch('/api/read', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ articleIds, read }),
  });
  return parseResponse<{ readIds: string[]; changedIds: string[] }>(res);
}

export async function importOpml(
  xml: string
): Promise<{ added: Feed[]; skipped: number; feeds: Feed[] }> {
  const res = await fetch('/api/opml/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ xml }),
  });
  return parseResponse<{ added: Feed[]; skipped: number; feeds: Feed[] }>(res);
}

export function getOpmlExportUrl(): string {
  return '/api/opml/export';
}
