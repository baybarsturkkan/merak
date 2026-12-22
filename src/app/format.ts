import { formatDays, studyDay } from '../lib/dates';

/** Türkçede yüzde işareti başa gelir: %87 */
export function pct(x: number | null | undefined, digits = 0): string {
  if (x === null || x === undefined || Number.isNaN(x)) return '—';
  return `%${(x * 100).toFixed(digits).replace('.', ',')}`;
}

export function num(n: number): string {
  return n.toLocaleString('tr-TR');
}

/** Aralığı okunur kılar: "yarın", "5 gün sonra", "3 ay sonra" */
export function inDays(days: number): string {
  return days <= 1 ? 'yarın' : `${formatDays(days)} sonra`;
}

/** Vadeyi okunur kılar: "şimdi", "yarın", "5 gün sonra", "3 ay sonra" */
export function dueLabel(due: Date, now: Date): string {
  return due <= now ? 'şimdi' : inDays(studyDay(due) - studyDay(now));
}

export function plural(n: number, word: string): string {
  return `${num(n)} ${word}`;
}
