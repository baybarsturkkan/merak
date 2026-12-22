/** Günlük hatırlatıcı: uygulama sunucusuz olduğu için takvimin kendi bildirimi kullanılır */

const TITLE = 'Merak: yıldızlarını kurtar';
const DETAIL = 'Sönen kartlarını tekrar et.';

const pad = (n: number) => String(n).padStart(2, '0');

/** Saati "20:30" olan ilk an (geçtiyse yarın) */
export function firstAt(time: string, now: Date): Date {
  const [h, m] = time.split(':').map(Number);
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h || 0, m || 0);
  if (d <= now) d.setDate(d.getDate() + 1);
  return d;
}

/** Saat dilimi yazılmaz: takvim, cihazın yerel saatini kullanır */
const local = (d: Date) =>
  `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;

export function reminderIcs(time: string, url: string, now: Date): string {
  const start = firstAt(time, now);
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Merak//Hatirlatici//TR',
    'BEGIN:VEVENT',
    'UID:gunluk-tekrar@merak',
    `DTSTAMP:${now.toISOString().replace(/[-:]|\.\d+/g, '')}`,
    `DTSTART:${local(start)}`,
    'DURATION:PT15M',
    'RRULE:FREQ=DAILY',
    `SUMMARY:${TITLE}`,
    `DESCRIPTION:${DETAIL}`,
    `URL:${url}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${TITLE}`,
    'TRIGGER:PT0M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}

export function googleCalendarUrl(time: string, url: string, now: Date): string {
  const start = firstAt(time, now);
  const q = new URLSearchParams({
    action: 'TEMPLATE',
    text: TITLE,
    details: `${DETAIL}\n${url}`,
    dates: `${local(start)}/${local(new Date(start.getTime() + 15 * 60_000))}`,
    recur: 'RRULE:FREQ=DAILY',
  });
  return `https://calendar.google.com/calendar/render?${q}`;
}
