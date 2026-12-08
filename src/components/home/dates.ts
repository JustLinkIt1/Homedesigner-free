/** "8 Dec 2026" in the reader's language, from an ISO date. */
export function feedDate(iso: string, lang: string): string {
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }).format(d);
  } catch {
    return iso;
  }
}

/** "Edited 2 h ago", from the same short units the projects list has always used. */
export function timeAgo(ts: number, t: (en: string) => string): string {
  const mins = Math.max(1, Math.round((Date.now() - ts) / 60000));
  if (mins < 60) return `${mins} ${t('min ago')}`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} ${t('h ago')}`;
  const days = Math.round(hours / 24);
  return days === 1 ? t('yesterday') : `${days} ${t('days ago')}`;
}
