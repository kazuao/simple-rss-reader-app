import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { getOpmlExportUrl } from '../api';
import type { Feed, FeedStatus } from '../types';
import {
  AlertIcon,
  CloseIcon,
  DownloadIcon,
  PlusIcon,
  UploadIcon,
} from './Icons';

interface SidebarProps {
  feeds: Feed[];
  feedStatuses: Record<string, FeedStatus>;
  unreadCountByFeed: Record<string, number>;
  totalUnreadCount: number;
  selectedFeedId: string | null;
  onSelectFeed: (feedId: string | null) => void;
  onAddFeed: (url: string) => Promise<void>;
  onDeleteFeed: (feed: Feed) => void;
  onImportOpml: (file: File) => Promise<void>;
  isOpenMobile: boolean;
  onCloseMobile: () => void;
  urlInputRef: React.RefObject<HTMLInputElement | null>;
}

export function Sidebar({
  feeds,
  feedStatuses,
  unreadCountByFeed,
  totalUnreadCount,
  selectedFeedId,
  onSelectFeed,
  onAddFeed,
  onDeleteFeed,
  onImportOpml,
  isOpenMobile,
  onCloseMobile,
  urlInputRef,
}: SidebarProps) {
  const [url, setUrl] = useState('');
  const [isAdding, setIsAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = url.trim();
    if (!trimmed || isAdding) return;

    setAddError(null);
    setIsAdding(true);
    try {
      await onAddFeed(trimmed);
      setUrl('');
    } catch (err: unknown) {
      setAddError(err instanceof Error ? err.message : 'サイトの追加に失敗しました');
    } finally {
      setIsAdding(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsImporting(true);
    try {
      await onImportOpml(file);
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <>
      {isOpenMobile && (
        <div
          className="sidebar-scrim"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}
      <aside
        className={`sidebar ${isOpenMobile ? 'is-open-mobile' : ''}`}
        aria-label="購読サイト管理"
      >
        <div className="sidebar-mobile-header">
          <span className="sidebar-section-title">購読サイト</span>
          <button
            type="button"
            className="icon-btn-circle"
            onClick={onCloseMobile}
            aria-label="サイドバーを閉じる"
          >
            <CloseIcon size={16} />
          </button>
        </div>

        <div className="sidebar-add-section">
          <form className="feed-add-pill" onSubmit={handleSubmit} noValidate>
            <label htmlFor="rss-url-input" className="visually-hidden">
              サイトまたはRSSのURLを追加
            </label>
            <input
              ref={urlInputRef}
              id="rss-url-input"
              type="text"
              inputMode="url"
              autoComplete="url"
              placeholder="サイトやRSSのURLを追加..."
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                if (addError) setAddError(null);
              }}
              disabled={isAdding}
              aria-invalid={addError ? 'true' : undefined}
              aria-describedby={addError ? 'rss-url-error' : undefined}
              className="feed-add-input"
            />
            <button
              type="submit"
              className="feed-add-orb"
              disabled={isAdding || !url.trim()}
              aria-label="サイトを追加"
              title="サイトを追加（通常のURLからRSSを自動検出します）"
            >
              {isAdding ? <span className="spinner-dot" aria-hidden="true" /> : <PlusIcon size={18} />}
            </button>
          </form>

          {addError && (
            <p id="rss-url-error" className="field-error" role="alert">
              {addError}
            </p>
          )}
          <p className="field-hint">
            RSS URLはもちろん、普通のブログURLからも自動検出します
          </p>
        </div>

        <nav className="sidebar-nav" aria-label="購読中のRSSサイト">
          <div className="sidebar-section-header">
            <h2 className="sidebar-section-title">購読リスト</h2>
            <span className="sidebar-count-caption">{feeds.length} サイト</span>
          </div>

          <ul className="feed-list">
            <li>
              <button
                type="button"
                className={`feed-item-btn ${selectedFeedId === null ? 'is-selected' : ''}`}
                onClick={() => {
                  onSelectFeed(null);
                  onCloseMobile();
                }}
              >
                <span className="feed-item-name">すべてのサイト</span>
                {totalUnreadCount > 0 && (
                  <span className="feed-unread-badge">{totalUnreadCount}</span>
                )}
              </button>
            </li>

            {feeds.map((feed) => {
              const status = feedStatuses[feed.id];
              const hasError = status && !status.ok;
              const unreadCount = unreadCountByFeed[feed.id] ?? 0;
              const isSelected = selectedFeedId === feed.id;

              return (
                <li key={feed.id} className={`feed-row ${isSelected ? 'is-selected' : ''}`}>
                  <button
                    type="button"
                    className={`feed-item-btn ${isSelected ? 'is-selected' : ''}`}
                    onClick={() => {
                      onSelectFeed(feed.id);
                      onCloseMobile();
                    }}
                    title={hasError ? `${feed.title} — 取得エラー: ${status.error}` : feed.feedUrl}
                  >
                    {hasError && (
                      <span
                        className="feed-error-icon"
                        aria-label={`取得エラー: ${status.error ?? '読み込み失敗'}`}
                        title={`取得エラー: ${status.error ?? '読み込み失敗'}`}
                      >
                        <AlertIcon size={15} />
                      </span>
                    )}
                    <span className="feed-item-name">{feed.title}</span>
                    {unreadCount > 0 && (
                      <span className="feed-unread-badge">{unreadCount}</span>
                    )}
                  </button>

                  <button
                    type="button"
                    className="feed-delete-btn"
                    onClick={() => onDeleteFeed(feed)}
                    aria-label={`${feed.title} を削除`}
                    title={`${feed.title} を削除`}
                  >
                    <CloseIcon size={14} />
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="sidebar-footer">
          <input
            ref={fileInputRef}
            type="file"
            accept=".opml,.xml,text/xml,application/xml"
            className="visually-hidden"
            onChange={handleFileChange}
            aria-label="OPMLファイルを選択"
          />
          <button
            type="button"
            className="opml-btn"
            onClick={() => fileInputRef.current?.click()}
            disabled={isImporting}
          >
            <UploadIcon size={14} />
            <span>{isImporting ? '読込中…' : 'OPMLインポート'}</span>
          </button>

          {feeds.length > 0 ? (
            <a href={getOpmlExportUrl()} download="simple-rss-reader-feeds.opml" className="opml-btn">
              <DownloadIcon size={14} />
              <span>OPMLエクスポート</span>
            </a>
          ) : (
            <button type="button" className="opml-btn" disabled>
              <DownloadIcon size={14} />
              <span>OPMLエクスポート</span>
            </button>
          )}
        </div>
      </aside>
    </>
  );
}
