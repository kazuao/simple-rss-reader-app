const FULL_FORMATTER = new Intl.DateTimeFormat('ja-JP', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

const TIME_FORMATTER = new Intl.DateTimeFormat('ja-JP', {
  hour: '2-digit',
  minute: '2-digit',
});

const MONTH_DAY_FORMATTER = new Intl.DateTimeFormat('ja-JP', {
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export function formatPublishedDate(iso: string | null): {
  label: string;
  full: string;
} {
  if (!iso) {
    return { label: '日時不明', full: '公開日時不明' };
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return { label: '日時不明', full: '公開日時不明' };
  }

  const full = FULL_FORMATTER.format(date);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMin = Math.floor(diffMs / 60_000);
  const diffHour = Math.floor(diffMs / 3_600_000);

  if (diffMs >= 0 && diffMin < 1) {
    return { label: 'たった今', full };
  }
  if (diffMs >= 0 && diffMin < 60) {
    return { label: `${diffMin}分前`, full };
  }
  if (diffMs >= 0 && diffHour < 24) {
    return { label: `${diffHour}時間前`, full };
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate()
  ) {
    return { label: `昨日 ${TIME_FORMATTER.format(date)}`, full };
  }

  if (date.getFullYear() === now.getFullYear()) {
    return { label: MONTH_DAY_FORMATTER.format(date), full };
  }

  return { label: full, full };
}

export function formatUpdatedTime(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return TIME_FORMATTER.format(date);
}
