import { DOMAINS, type Domain, type ReviewEvent } from './schema';
import { cardPhase, type CardState, type Derived, type ReadingView } from './state';
import { trials, type FSRS } from './srs';
import { addDays, localDateKey, startOfWeek, studyDay, studyDayStart } from './dates';

export interface Rate {
  n: number;
  success: number;
  rate: number | null;
}

function rate(n: number, success: number): Rate {
  return { n, success, rate: n ? success / n : null };
}

/** Hatırlandı sayılan not: Zorlandım, Bildim, Çok kolay */
export const recalled = (r: ReviewEvent) => r.rating >= 2;

/**
 * Gerçek hatırlama oranı: yalnızca hatırlama denemeleri (ön test değil).
 * Kart o gün daha önce görüldüyse sayılmaz; dakikalar önce okunan cevabı tekrarlamak
 * hatırlama değildir. `reviews` zaman sıralı olmalı.
 */
export function trueRetention(
  reviews: ReviewEvent[],
  since: Date,
  filter: (r: ReviewEvent) => boolean = () => true,
): Rate {
  const from = since.getTime();
  const tries = realTries(reviews).filter((r) => new Date(r.ts).getTime() >= from && filter(r));
  return rate(tries.length, tries.filter(recalled).length);
}

/** Son ayın oranına güvenmek için gereken en az deneme. Tasarım seçimi */
const STEADY_MIN = 20;

/**
 * Tek cümlelik hatırlama oranı: son 30 günün. O günlerde deneme azsa bütün geçmişin; yoksa uzun bir aradan
 * sonraki dört cevap, yılların oranını %82’den %50’ye indirmiş görünürdü.
 */
export function steadyRetention(reviews: ReviewEvent[], now: Date): Rate {
  const month = trueRetention(reviews, addDays(now, -30));
  return month.n >= STEADY_MIN ? month : trueRetention(reviews, new Date(0));
}

/** Kartın o çalışma günündeki ilk hatırlama denemeleri (dakikalar önce okunan cevabı tekrarlamak sayılmaz) */
function realTries(reviews: ReviewEvent[]): ReviewEvent[] {
  const seen = new Set<string>();
  return reviews.filter((r) => {
    const key = `${r.cardId}|${studyDay(new Date(r.ts))}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return r.phase === 'tekrar';
  });
}

export interface ModelCheck {
  n: number;
  expected: number;
  actual: number;
  /** Hesap kusursuz olsa bile rastlantının yaratabileceği fark (%95) */
  noise: number;
}

/** Hesabın beklediği ortalama hatırlama ile gerçekte olan */
export function modelCheck(states: CardState[], f: FSRS): ModelCheck | null {
  const all = states.flatMap((s) => trials(f, s.reviews));
  if (!all.length) return null;
  return {
    n: all.length,
    expected: all.reduce((a, t) => a + t.expected, 0) / all.length,
    actual: all.filter((t) => t.ok).length / all.length,
    noise: (1.96 * Math.sqrt(all.reduce((a, t) => a + t.expected * (1 - t.expected), 0))) / all.length,
  };
}

/** Bundan az denemeyle karşılaştırma yapılmaz */
export const MODEL_MIN = 50;

/**
 * Hesap tutuyor mu? Yalnızca rastlantıyla açıklanamayan ve en az 3 puanlık farka “tutmuyor” denir.
 * Sabit bir eşik az denemede yanıltır: hesap doğruyken bile ±5 puan, 50 denemede dört kişiden birine
 * boşuna ayar değiştirtirdi.
 */
export function modelVerdict(m: ModelCheck): 'az' | 'iyi' | 'kotu' | 'uygun' {
  if (m.n < MODEL_MIN) return 'az';
  const diff = m.actual - m.expected;
  if (Math.abs(diff) <= Math.max(0.03, m.noise)) return 'uygun';
  return diff > 0 ? 'iyi' : 'kotu';
}

/** Kalibrasyon: "eminim" dediğinde gerçekte ne kadar doğru çıkıyorsun? */
export function calibration(reviews: ReviewEvent[], since?: Date): Array<{ confidence: 1 | 2 | 3 } & Rate> {
  const from = since?.getTime() ?? 0;
  const acc = { 1: [0, 0], 2: [0, 0], 3: [0, 0] } as Record<1 | 2 | 3, [number, number]>;
  for (const r of realTries(reviews)) {
    if (!r.confidence || new Date(r.ts).getTime() < from) continue;
    acc[r.confidence][0]++;
    if (recalled(r)) acc[r.confidence][1]++;
  }
  return ([1, 2, 3] as const).map((c) => ({ confidence: c, ...rate(acc[c][0], acc[c][1]) }));
}

export interface DomainRow {
  domain: Domain;
  total: number;
  yeni: number;
  ogreniliyor: number;
  tekrar: number;
  olgun: number;
  suspended: number;
  recall30: Rate;
  curiosity: number | undefined;
}

export function domainBreakdown(d: Derived, now: Date): DomainRow[] {
  const since = addDays(now, -30);
  const domainOf = new Map(d.states.map((s) => [s.card.id, s.card.domain]));
  return DOMAINS.map((domain) => {
    const states = d.states.filter((s) => s.card.domain === domain);
    const row: DomainRow = {
      domain,
      total: states.length,
      yeni: 0,
      ogreniliyor: 0,
      tekrar: 0,
      olgun: 0,
      suspended: 0,
      recall30: trueRetention(d.reviews, since, (r) => domainOf.get(r.cardId) === domain),
      curiosity: d.domainCuriosity[domain],
    };
    for (const s of states) {
      if (s.suspended) row.suspended++;
      row[cardPhase(s)]++;
    }
    return row;
  });
}

/** Güven düzeyine göre son cevapların tek tek sonuçları, eskiden yeniye */
export function answerTrail(reviews: ReviewEvent[], confidence: 1 | 2 | 3, limit = 40): boolean[] {
  return realTries(reviews)
    .filter((r) => r.confidence === confidence)
    .slice(-limit)
    .map(recalled);
}

export interface DayStar {
  cardId: string;
  domain: Domain;
  /** O günkü ilk denemede hatırlandı mı; gelecek günlerde null */
  ok: boolean | null;
}

export interface DayStars {
  /** Eskiden yeniye, sonuncusu bugün */
  past: Array<{ date: Date; stars: DayStar[] }>;
  /** İlki bugün (gecikmişler dahil) */
  next: Array<{ date: Date; stars: DayStar[] }>;
}

/** Geçen günlerde çalışılan, gelecek günlerde vadesi gelen kartlar; her kart günde bir kez sayılır */
export function dayStars(d: Pick<Derived, 'states' | 'reviews'>, now: Date, days = 14): DayStars {
  const today = studyDay(now);
  const past = Array.from({ length: days }, (_, i) => ({ date: studyDayStart(today - days + 1 + i), stars: [] as DayStar[] }));
  const next = Array.from({ length: days }, (_, i) => ({ date: studyDayStart(today + i), stars: [] as DayStar[] }));
  const domainOf = new Map(d.states.map((s) => [s.card.id, s.card.domain]));
  const seen = new Set<string>();
  for (const r of d.reviews) {
    const day = studyDay(new Date(r.ts));
    const slot = past[day - today + days - 1];
    const domain = domainOf.get(r.cardId);
    if (!slot || !domain || seen.has(`${r.cardId}|${day}`)) continue;
    seen.add(`${r.cardId}|${day}`);
    slot.stars.push({ cardId: r.cardId, domain, ok: recalled(r) });
  }
  for (const s of d.states) {
    if (s.isNew || s.suspended) continue;
    next[Math.max(0, studyDay(s.fsrs.due) - today)]?.stars.push({ cardId: s.card.id, domain: s.card.domain, ok: null });
  }
  for (const { stars } of [...past, ...next]) stars.sort((a, b) => DOMAINS.indexOf(a.domain) - DOMAINS.indexOf(b.domain));
  return { past, next };
}

/** Emin olup yanıldığın kartlar (en yeniden eskiye, kart başına bir kez) */
export function confidentErrors(reviews: ReviewEvent[], limit = 20): ReviewEvent[] {
  const seen = new Set<string>();
  const out: ReviewEvent[] = [];
  for (let i = reviews.length - 1; i >= 0 && out.length < limit; i--) {
    const r = reviews[i];
    if (r.confidence === 3 && r.rating === 1 && !seen.has(r.cardId)) {
      seen.add(r.cardId);
      out.push(r);
    }
  }
  return out;
}

/**
 * Çalışılan günlerin serisi. Tek bir boş gün seriyi bozmaz: bir günü kaçırmak alışkanlığın oluşmasını
 * kayda değer biçimde etkilemez (Lally ve ark., 2010), serinin bozulduğunu görmek ise devam etme
 * isteğini azaltır (Silverman ve Barasch, 2023).
 */
export function streak(reviews: ReviewEvent[], now: Date): number {
  const days = new Set(reviews.map((r) => studyDay(new Date(r.ts))));
  const today = studyDay(now);
  let n = 0;
  let missed = 0;
  // Bugün henüz çalışılmadıysa eksik sayılmaz
  for (let d = days.has(today) ? today : today - 1; missed < 2; d--) {
    if (days.has(d)) {
      n++;
      missed = 0;
    } else missed++;
  }
  return n;
}

/**
 * Bugünden önceki son çalışma gününden bu yana geçen gün; öyle bir gün yoksa 0. Uzun aradan dönülen gün
 * boyunca aynı kalır: ilk cevapla sıfırlansa ana düğme kısa turdan uzuna atlardı. `reviews` zaman sıralı olmalı
 */
export function daysAway(reviews: ReviewEvent[], now: Date): number {
  const today = studyDay(now);
  for (let i = reviews.length - 1; i >= 0; i--) {
    const day = studyDay(new Date(reviews[i].ts));
    if (day < today) return today - day;
  }
  return 0;
}

/** Bugün kaç ayrı kart görüldü. `reviews` zaman sıralı olmalı */
export function seenToday(reviews: ReviewEvent[], now: Date): number {
  const today = studyDay(now);
  const ids = new Set<string>();
  for (let i = reviews.length - 1; i >= 0 && studyDay(new Date(reviews[i].ts)) >= today; i--) ids.add(reviews[i].cardId);
  return ids.size;
}

/** Son N günde kaç gün çalışıldı */
export function activeDays(reviews: ReviewEvent[], now: Date, days = 30): number {
  const from = studyDay(now) - days;
  return new Set(reviews.map((r) => studyDay(new Date(r.ts))).filter((d) => d > from)).size;
}

export function readingsThisWeek(readings: ReadingView[], now: Date): number {
  const from = localDateKey(startOfWeek(now));
  const to = localDateKey(addDays(startOfWeek(now), 6));
  return readings.filter((r) => r.date >= from && r.date <= to).length;
}

export function readingsPerWeek(readings: ReadingView[], now: Date, weeks = 8): Array<{ start: Date; count: number }> {
  const thisWeek = startOfWeek(now);
  return Array.from({ length: weeks }, (_, i) => {
    const start = addDays(thisWeek, -7 * (weeks - 1 - i));
    const from = localDateKey(start);
    const to = localDateKey(addDays(start, 6));
    return { start, count: readings.filter((r) => r.date >= from && r.date <= to).length };
  });
}

/** Kart başına gerçek süre (sn): kullanıcının son kayıtlarının ortancası; az veri varken varsayılan */
export function typicalSeconds(reviews: ReviewEvent[]): { yeni: number; tekrar: number } {
  const median = (phase: ReviewEvent['phase'], fallback: number) => {
    const ms = reviews
      .filter((r) => r.phase === phase && r.ms)
      .slice(-60)
      .map((r) => r.ms! / 1000)
      .sort((a, b) => a - b);
    return ms.length < 5 ? fallback : Math.min(180, ms[Math.floor((ms.length - 1) / 2)]);
  };
  return { yeni: median('ontest', 60), tekrar: median('tekrar', 25) };
}

export function pendingReadings(readings: ReadingView[]): ReadingView[] {
  return readings.filter((r) => r.cardIds.length === 0);
}
