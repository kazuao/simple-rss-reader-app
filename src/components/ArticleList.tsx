import type { Article, Feed, FeedStatus } from '../types';
import { formatPublishedDate, formatUpdatedTime } from '../utils/formatDate';
import {
  AlertIcon,
  CheckCircleIcon,
  CheckDoubleIcon,
  ExternalLinkIcon,
  PlusIcon,
  RssLogoIcon,
} from './Icons';

interface ArticleListProps {
  articles: Article[];
  selectedFeed: Feed | null;
  selectedFeedStatus: FeedStatus | null;
  hasAnyFeeds: boolean;
  isInitialLoading: boolean;
  fetchedAt: string | null;
  unreadInScopeCount: number;
  onOpenArticle: (article: Article) => void;
  onMarkRead: (article: Article) => void;
  onFocusAddFeed: () => void;
  onMarkAllRead: () => void;
  onRefresh: () => void;
}

export function ArticleList({
  articles,
  selectedFeed,
  selectedFeedStatus,
  hasAnyFeeds,
  isInitialLoading,
  fetchedAt,
  unreadInScopeCount,
  onOpenArticle,
  onMarkRead,
  onFocusAddFeed,
  onMarkAllRead,
  onRefresh,
}: ArticleListProps) {
  const headingTitle = selectedFeed ? selectedFeed.title : '未読の記事';
  const updatedTime = formatUpdatedTime(fetchedAt);

  return (
    <main className="main-content">
      <div className="content-header">
        <div className="content-header-text">
          <h1 className="content-title">{headingTitle}</h1>
          <p className="content-meta">
            {hasAnyFeeds ? (
              <>
                <span>未読 {unreadInScopeCount} 件</span>
                {updatedTime && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>最終更新 {updatedTime}</span>
                  </>
                )}
              </>
            ) : (
              <span>購読したいサイトのURLを登録してはじめましょう</span>
            )}
          </p>
        </div>

        {hasAnyFeeds && unreadInScopeCount > 0 && (
          <button
            type="button"
            className="btn-secondary btn-mobile-mark-all"
            onClick={onMarkAllRead}
          >
            <CheckDoubleIcon size={16} />
            <span>すべて既読</span>
          </button>
        )}
      </div>

      {selectedFeedStatus && !selectedFeedStatus.ok && (
        <div className="inline-error-banner" role="alert">
          <AlertIcon size={18} />
          <div className="inline-error-body">
            <strong>このサイトのフィード取得に失敗しました</strong>
            <span>{selectedFeedStatus.error ?? 'ネットワークまたはRSS形式を確認してください'}</span>
          </div>
          <button type="button" className="btn-tertiary" onClick={onRefresh}>
            再試行
          </button>
        </div>
      )}

      {isInitialLoading ? (
        <div className="skeleton-list" aria-busy="true" aria-label="記事を読み込み中">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="skeleton-row">
              <div className="skeleton-line skeleton-title" />
              <div className="skeleton-line skeleton-meta" />
            </div>
          ))}
        </div>
      ) : !hasAnyFeeds ? (
        <section className="empty-state-card">
          <div className="empty-state-icon" aria-hidden="true">
            <RssLogoIcon size={28} />
          </div>
          <h2 className="empty-state-title">購読中のRSSサイトはまだありません</h2>
          <p className="empty-state-desc">
            左のサイドバーに気になるニュースサイトやブログのURLを貼り付けるだけで、RSS/Atomを自動検出して新着記事を日付順にまとめます。
            <br />
            他のRSSリーダーをお使いの場合は、OPMLインポートからも一括登録できます。
          </p>
          <button type="button" className="btn-primary" onClick={onFocusAddFeed}>
            <PlusIcon size={18} />
            <span>最初のサイトを追加する</span>
          </button>
        </section>
      ) : articles.length === 0 ? (
        <section className="empty-state-card">
          <h2 className="empty-state-title">未読の記事はありません</h2>
          <p className="empty-state-desc">
            すべて読み終わりました。新しい記事が配信されるとここに表示されます。
          </p>
        </section>
      ) : (
        <ol className="article-list">
          {articles.map((article) => {
            const dateInfo = formatPublishedDate(article.publishedAt);
            const hasLink = Boolean(article.link);

            return (
              <li key={article.id} className="article-list-item">
                <article className="article-row">
                  <div className="article-row-main">
                    <span className="unread-dot" aria-label="未読" />
                    <h2 className="article-title" title={article.title}>
                      {hasLink ? (
                        <a
                          href={article.link}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="article-title-link"
                          onClick={() => onOpenArticle(article)}
                          onAuxClick={(e) => {
                            if (e.button === 1) onOpenArticle(article);
                          }}
                        >
                          {article.title}
                        </a>
                      ) : (
                        <span>{article.title}</span>
                      )}
                    </h2>
                  </div>

                  <div className="article-row-meta">
                    <span className="article-feed-name" title={article.feedTitle}>
                      {article.feedTitle}
                    </span>
                    <time
                      className="article-date"
                      dateTime={article.publishedAt ?? undefined}
                      title={dateInfo.full}
                    >
                      {dateInfo.label}
                    </time>

                    <div className="article-actions">
                      {hasLink && (
                        <a
                          href={article.link}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-open"
                          title="別タブで開く（⌘+クリック / 中クリックでバックグラウンド表示）"
                          onClick={() => onOpenArticle(article)}
                          onAuxClick={(e) => {
                            if (e.button === 1) onOpenArticle(article);
                          }}
                        >
                          <span>オープン</span>
                          <ExternalLinkIcon size={12} />
                        </a>
                      )}

                      <button
                        type="button"
                        className="btn-read-toggle"
                        onClick={() => onMarkRead(article)}
                        aria-label="既読にする"
                        title="既読にする"
                      >
                        <CheckCircleIcon size={15} />
                      </button>
                    </div>
                  </div>
                </article>
              </li>
            );
          })}
        </ol>
      )}
    </main>
  );
}
