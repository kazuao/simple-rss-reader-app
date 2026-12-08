import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addFeed,
  deleteFeed,
  fetchArticles,
  importOpml,
  restoreFeed,
  setArticlesRead,
} from './api';
import { ArticleList } from './components/ArticleList';
import { Header } from './components/Header';
import { Sidebar } from './components/Sidebar';
import { ToastRegion } from './components/ToastRegion';
import { useTheme } from './hooks/useTheme';
import type { Article, Feed, FeedStatus, ToastItem } from './types';

function mergeAndSortArticles(existing: Article[], incoming: Article[]): Article[] {
  const byKey = new Map<string, Article>();
  for (const item of existing) {
    byKey.set(`${item.feedId}::${item.id}`, item);
  }
  for (const item of incoming) {
    byKey.set(`${item.feedId}::${item.id}`, item);
  }
  return Array.from(byKey.values()).sort((a, b) => {
    const ta = a.publishedAt ? Date.parse(a.publishedAt) : 0;
    const tb = b.publishedAt ? Date.parse(b.publishedAt) : 0;
    if (tb !== ta) return tb - ta;
    return a.title.localeCompare(b.title, 'ja');
  });
}

export function App() {
  const { resolvedScheme, toggleTheme } = useTheme();
  const [feeds, setFeeds] = useState<Feed[]>([]);
  const [articles, setArticles] = useState<Article[]>([]);
  const [readIds, setReadIds] = useState<string[]>([]);
  const [feedStatuses, setFeedStatuses] = useState<Record<string, FeedStatus>>({});
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);

  const [selectedFeedId, setSelectedFeedId] = useState<string | null>(null);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [toast, setToast] = useState<ToastItem | null>(null);

  const urlInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback((item: Omit<ToastItem, 'id'>) => {
    setToast({ ...item, id: `${Date.now()}-${Math.random()}` });
  }, []);

  const loadAll = useCallback(
    async (isManual = false) => {
      if (isManual) setIsRefreshing(true);
      try {
        const res = await fetchArticles(isManual);
        setFeeds(res.feeds);
        setReadIds(res.readIds);
        setArticles(res.articles);
        const statusMap: Record<string, FeedStatus> = {};
        for (const st of res.feedStatuses) {
          statusMap[st.feedId] = st;
        }
        setFeedStatuses(statusMap);
        setFetchedAt(res.fetchedAt);

        const failedCount = res.feedStatuses.filter((s) => !s.ok).length;
        if (isManual) {
          if (failedCount > 0) {
            showToast({
              message: `記事を更新しました（${failedCount}サイトで取得エラー）`,
              tone: 'error',
            });
          } else {
            showToast({ message: '記事を最新に更新しました' });
          }
        }
      } catch (err: unknown) {
        showToast({
          message: err instanceof Error ? err.message : '記事の取得に失敗しました',
          tone: 'error',
        });
      } finally {
        setIsInitialLoading(false);
        setIsRefreshing(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    void loadAll(false);
  }, [loadAll]);

  const readIdSet = useMemo(() => new Set(readIds), [readIds]);

  const unreadCountByFeed = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const article of articles) {
      if (!readIdSet.has(article.id)) {
        counts[article.feedId] = (counts[article.feedId] ?? 0) + 1;
      }
    }
    return counts;
  }, [articles, readIdSet]);

  const totalUnreadCount = useMemo(() => {
    let count = 0;
    for (const article of articles) {
      if (!readIdSet.has(article.id)) count += 1;
    }
    return count;
  }, [articles, readIdSet]);

  const scopedArticles = useMemo(() => {
    if (!selectedFeedId) return articles;
    return articles.filter((a) => a.feedId === selectedFeedId);
  }, [articles, selectedFeedId]);

  const unreadInScopeArticles = useMemo(
    () => scopedArticles.filter((a) => !readIdSet.has(a.id)),
    [scopedArticles, readIdSet]
  );

  const selectedFeed = useMemo(
    () => feeds.find((f) => f.id === selectedFeedId) ?? null,
    [feeds, selectedFeedId]
  );

  const handleAddFeed = useCallback(
    async (url: string) => {
      const { feed, articles: newArticles } = await addFeed(url);
      setFeeds((prev) => [...prev, feed]);
      setArticles((prev) => mergeAndSortArticles(prev, newArticles));
      setFeedStatuses((prev) => ({
        ...prev,
        [feed.id]: { feedId: feed.id, ok: true, itemCount: newArticles.length },
      }));
      setFetchedAt(new Date().toISOString());
      showToast({ message: `「${feed.title}」を追加しました（${newArticles.length}件）` });
    },
    [showToast]
  );

  const handleDeleteFeed = useCallback(
    async (feed: Feed) => {
      const removedArticles = articles.filter((a) => a.feedId === feed.id);
      const removedStatus = feedStatuses[feed.id];
      const wasSelected = selectedFeedId === feed.id;

      // Optimistic removal
      setFeeds((prev) => prev.filter((f) => f.id !== feed.id));
      setArticles((prev) => prev.filter((a) => a.feedId !== feed.id));
      if (wasSelected) setSelectedFeedId(null);

      try {
        const { deleted, index } = await deleteFeed(feed.id);
        showToast({
          message: `「${deleted.title}」を削除しました`,
          undoLabel: '元に戻す',
          onUndo: async () => {
            try {
              const restored = await restoreFeed(deleted, index, removedArticles);
              setFeeds(restored.feeds);
              const articlesToRestore =
                restored.articles.length > 0 ? restored.articles : removedArticles;
              setArticles((prev) => mergeAndSortArticles(prev, articlesToRestore));
              setFeedStatuses((prev) => ({
                ...prev,
                [deleted.id]: restored.status ?? removedStatus,
              }));
              if (wasSelected) setSelectedFeedId(deleted.id);
              showToast({ message: `「${deleted.title}」を元に戻しました` });
            } catch (undoErr: unknown) {
              showToast({
                message:
                  undoErr instanceof Error ? undoErr.message : '復元に失敗しました',
                tone: 'error',
              });
            }
          },
        });
      } catch (err: unknown) {
        // Revert optimistic removal on failure
        setFeeds((prev) => [...prev, feed]);
        setArticles((prev) => mergeAndSortArticles(prev, removedArticles));
        if (wasSelected) setSelectedFeedId(feed.id);
        showToast({
          message: err instanceof Error ? err.message : '削除に失敗しました',
          tone: 'error',
        });
      }
    },
    [articles, feedStatuses, selectedFeedId, showToast]
  );

  const updateReadState = useCallback(
    async (targetIds: string[], read: boolean) => {
      if (targetIds.length === 0) return;

      // Optimistic update
      setReadIds((prev) => {
        const next = new Set(prev);
        for (const id of targetIds) {
          if (read) next.add(id);
          else next.delete(id);
        }
        return Array.from(next);
      });

      try {
        const res = await setArticlesRead(targetIds, read);
        setReadIds(res.readIds);
      } catch (err: unknown) {
        // Sync back from server on error
        void loadAll(false);
        showToast({
          message: err instanceof Error ? err.message : '既読状態の保存に失敗しました',
          tone: 'error',
        });
      }
    },
    [loadAll, showToast]
  );

  const handleOpenArticle = useCallback(
    (article: Article) => {
      if (!readIdSet.has(article.id)) {
        void updateReadState([article.id], true);
      }
    },
    [readIdSet, updateReadState]
  );

  const handleMarkRead = useCallback(
    (article: Article) => {
      if (!readIdSet.has(article.id)) {
        void updateReadState([article.id], true);
      }
    },
    [readIdSet, updateReadState]
  );

  const handleMarkAllRead = useCallback(async () => {
    const idsToMark = unreadInScopeArticles.map((a) => a.id);
    if (idsToMark.length === 0) return;

    await updateReadState(idsToMark, true);
    const scopeLabel = selectedFeed ? `「${selectedFeed.title}」の` : '';
    showToast({
      message: `${scopeLabel}${idsToMark.length}件を既読にしました`,
      undoLabel: '元に戻す',
      onUndo: async () => {
        await updateReadState(idsToMark, false);
        showToast({ message: `${idsToMark.length}件を未読に戻しました` });
      },
    });
  }, [selectedFeed, showToast, unreadInScopeArticles, updateReadState]);

  const handleImportOpml = useCallback(
    async (file: File) => {
      try {
        const xml = await file.text();
        const res = await importOpml(xml);
        if (res.added.length === 0) {
          showToast({
            message: `新規追加はありませんでした（重複スキップ ${res.skipped}件）`,
          });
          return;
        }
        showToast({
          message: `${res.added.length}サイトをインポートしました${
            res.skipped > 0 ? `（重複 ${res.skipped}件スキップ）` : ''
          }`,
        });
        await loadAll(false);
      } catch (err: unknown) {
        showToast({
          message: err instanceof Error ? err.message : 'OPMLのインポートに失敗しました',
          tone: 'error',
        });
      }
    },
    [loadAll, showToast]
  );

  const handleFocusAddFeed = useCallback(() => {
    setIsMobileSidebarOpen(true);
    requestAnimationFrame(() => {
      urlInputRef.current?.focus();
    });
  }, []);

  return (
    <div className="app-shell">
      <Header
        unreadInScopeCount={unreadInScopeArticles.length}
        isRefreshing={isRefreshing}
        onRefresh={() => void loadAll(true)}
        onMarkAllRead={() => void handleMarkAllRead()}
        resolvedTheme={resolvedScheme}
        onToggleTheme={toggleTheme}
        onOpenMobileSidebar={() => setIsMobileSidebarOpen(true)}
      />

      <div className="workspace-container">
        <Sidebar
          feeds={feeds}
          feedStatuses={feedStatuses}
          unreadCountByFeed={unreadCountByFeed}
          totalUnreadCount={totalUnreadCount}
          selectedFeedId={selectedFeedId}
          onSelectFeed={setSelectedFeedId}
          onAddFeed={handleAddFeed}
          onDeleteFeed={(feed) => void handleDeleteFeed(feed)}
          onImportOpml={handleImportOpml}
          isOpenMobile={isMobileSidebarOpen}
          onCloseMobile={() => setIsMobileSidebarOpen(false)}
          urlInputRef={urlInputRef}
        />

        <ArticleList
          articles={unreadInScopeArticles}
          selectedFeed={selectedFeed}
          selectedFeedStatus={selectedFeedId ? (feedStatuses[selectedFeedId] ?? null) : null}
          hasAnyFeeds={feeds.length > 0}
          isInitialLoading={isInitialLoading}
          fetchedAt={fetchedAt}
          unreadInScopeCount={unreadInScopeArticles.length}
          onOpenArticle={handleOpenArticle}
          onMarkRead={handleMarkRead}
          onFocusAddFeed={handleFocusAddFeed}
          onMarkAllRead={() => void handleMarkAllRead()}
          onRefresh={() => void loadAll(true)}
        />
      </div>

      <ToastRegion toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
