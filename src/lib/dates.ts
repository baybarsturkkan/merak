const DAY = 24 * 60 * 60 * 1000;

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** Yerel saate göre YYYY-MM-DD */
export function localDateKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function addDays(d: Date, n: number): Date {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
}

/** Haftanın başı: pazartesi 00:00 (yerel) */
export function startOfWeek(d: Date): Date {
  const s = startOfDay(d);
  const dow = (s.getDay() + 6) % 7; // pazartesi = 0
  return addDays(s, -dow);
}

/**
 * Çalışma günü 04.00'te başlar: gece yarısından sonra çalışan için gün henüz bitmemiştir.
 * Tekrarların arasına uyku girsin diye takvim günü değil bu gün sayılır.
 */
const DAY_START_HOUR = 4;

const shifted = (d: Date) => new Date(d.getTime() - DAY_START_HOUR * 3_600_000);

/** Çalışma gününün sıra numarası; iki numaranın farkı geçen gün sayısıdır */
export function studyDay(d: Date): number {
  const s = shifted(d);
  return Date.UTC(s.getFullYear(), s.getMonth(), s.getDate()) / DAY;
}

/** Çalışma gününün başladığı an (yerel 04.00) */
export function studyDayStart(day: number): Date {
  const u = new Date(day * DAY);
  return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate(), DAY_START_HOUR);
}

/** Çalışma gününün YYYY-MM-DD anahtarı */
export function studyDayKey(d: Date): string {
  return localDateKey(shifted(d));
}

/** Gün sayısını kısa Türkçe metne çevirir: "3 gün", "2 ay", "1,5 yıl" */
export function formatDays(d: number): string {
  if (d < 30) return `${Math.round(d)} gün`;
  const mo = d / 30.44;
  if (Math.round(mo) < 12) return `${Math.round(mo)} ay`;
  const y = d / 365.25;
  return `${y < 10 ? y.toFixed(1).replace('.', ',').replace(',0', '') : Math.round(y)} yıl`;
}

const MONTHS = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
const MONTHS_LONG = [
  'Ocak',
  'Şubat',
  'Mart',
  'Nisan',
  'Mayıs',
  'Haziran',
  'Temmuz',
  'Ağustos',
  'Eylül',
  'Ekim',
  'Kasım',
  'Aralık',
];

/** "26 Eki" */
export function shortDate(d: Date): string {
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** "Ekim 2026" */
export function monthLabel(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return `${MONTHS_LONG[m - 1]} ${y}`;
}

/** Olay kimliği; güvenli olmayan bağlamda (LAN üzerinden http) da çalışır */
export function newId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
