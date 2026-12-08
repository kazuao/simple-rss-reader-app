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

export interface ArticlesResponse {
  feeds: Feed[];
  readIds: string[];
  articles: Article[];
  feedStatuses: FeedStatus[];
  fetchedAt: string;
}

export interface ToastItem {
  id: string;
  message: string;
  tone?: 'default' | 'error';
  undoLabel?: string;
  onUndo?: () => void | Promise<void>;
}
