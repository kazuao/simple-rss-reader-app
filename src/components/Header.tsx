import {
  CheckDoubleIcon,
  MenuIcon,
  MoonIcon,
  RefreshIcon,
  RssLogoIcon,
  SunIcon,
} from './Icons';

interface HeaderProps {
  unreadInScopeCount: number;
  isRefreshing: boolean;
  onRefresh: () => void;
  onMarkAllRead: () => void;
  resolvedTheme: 'light' | 'dark';
  onToggleTheme: () => void;
  onOpenMobileSidebar: () => void;
}

export function Header({
  unreadInScopeCount,
  isRefreshing,
  onRefresh,
  onMarkAllRead,
  resolvedTheme,
  onToggleTheme,
  onOpenMobileSidebar,
}: HeaderProps) {
  return (
    <header className="top-nav">
      <div className="top-nav-inner">
        <div className="top-nav-left">
          <button
            type="button"
            className="icon-btn-outline mobile-menu-btn"
            onClick={onOpenMobileSidebar}
            aria-label="購読サイト一覧を開く"
          >
            <MenuIcon size={20} />
          </button>

          <div className="brand">
            <span className="brand-mark" aria-hidden="true">
              <RssLogoIcon size={20} />
            </span>
            <span className="brand-name">Simple RSS</span>
          </div>
        </div>

        <div className="top-nav-actions">
          <button
            type="button"
            className="btn-secondary btn-compact"
            onClick={onMarkAllRead}
            disabled={unreadInScopeCount === 0}
            title="現在表示中の未読記事をすべて既読にします"
          >
            <CheckDoubleIcon size={16} />
            <span className="btn-label-desktop">すべて既読</span>
          </button>

          <button
            type="button"
            className="icon-btn-outline"
            onClick={onRefresh}
            disabled={isRefreshing}
            aria-label="記事を最新に更新"
            title="記事を最新に更新"
          >
            <RefreshIcon size={17} className={isRefreshing ? 'is-spinning' : ''} />
          </button>

          <button
            type="button"
            className="icon-btn-outline"
            onClick={onToggleTheme}
            aria-label={
              resolvedTheme === 'dark'
                ? 'ライトモードに切り替える'
                : 'ダークモードに切り替える'
            }
            title={
              resolvedTheme === 'dark'
                ? 'ライトモードに切り替える'
                : 'ダークモードに切り替える'
            }
          >
            {resolvedTheme === 'dark' ? <SunIcon size={18} /> : <MoonIcon size={18} />}
          </button>
        </div>
      </div>
    </header>
  );
}
