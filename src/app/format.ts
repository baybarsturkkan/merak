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

/** Bir anı kısaca yazar: “bugün 14:32”, “27 Eki 2026 21:05” */
export function moment(iso: string, now: Date): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  const day = d.toDateString() === now.toDateString() ? 'bugün' : d.toLocaleDateString('tr-TR', { dateStyle: 'medium' });
  return `${day} ${time}`;
}

export function plural(n: number, word: string): string {
  return `${num(n)} ${word}`;
}
