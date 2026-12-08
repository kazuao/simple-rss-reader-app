export interface Feed {
  id: string;
  title: string;
  feedUrl: string;
  siteUrl: string;
  addedAt: string;
}

export interface Article {
  id: string;
  feedId: string;
  feedTitle: string;
  title: string;
  link: string;
  snippet: string;
  publishedAt: string | null;
}

export interface FeedStatus {
  feedId: string;
  ok: boolean;
  error?: string;
  itemCount: number;
}

export interface StoreData {
  feeds: Feed[];
  readIds: string[];
}

export interface ArticleCacheData {
  articles: Article[];
  feedStatuses: FeedStatus[];
  fetchedAt: string | null;
}
