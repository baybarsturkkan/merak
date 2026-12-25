import { fsrs, generatorParameters, get_fuzz_range, State, type FSRS } from 'ts-fsrs';
import type { Domain, ReviewEvent } from './schema';
import type { CardState } from './state';
import { studyDay, studyDayStart } from './dates';
import { hash01 } from './orbit';

export { State };
export type { FSRS };

/** Unutma ve pekişme formülleri FSRS-6'dan gelir; takvimi aşağıdaki kurallar kurar */
export function makeScheduler(retention: number): FSRS {
  return fsrs(generatorParameters({ request_retention: retention, enable_fuzz: false, enable_short_term: true }));
}

/** Bir kartın hafızadaki hâli; saklanmaz, olaylardan hesaplanır */
export interface Memory {
  /** New: hiç görülmedi · Learning/Relearning: son denemede bilinemedi · Review: hatırlandı */
  state: State;
  due: Date;
  last: Date | null;
  /** Hatırlama olasılığının %90'a indiği gün sayısı */
  stability: number;
  /** 1–10 */
  difficulty: number;
  reps: number;
  lapses: number;
  /** Emin olunup yanılınan son çalışma günü */
  sureErrorDay?: number;
}

const FRESH: Memory = {
  state: State.New,
  due: new Date(0),
  last: null,
  stability: 0,
  difficulty: 0,
  reps: 0,
  lapses: 0,
};

const MAX_INTERVAL = 36500;

export interface Answer {
  rating: 1 | 2 | 3 | 4;
  confidence?: 1 | 2 | 3;
}

/**
 * Bir cevaptan sonra kartın yeni hâli.
 *
 * Hafıza formülleri FSRS-6'nındır. Takvim kuralları (kanıtlar ve sınırları: evidence.ts):
 * 1. En kısa ara ertesi çalışma günüdür. Dakikalık adımlar yok: tekrarı günlere yaymak bir güne
 *    yığmaktan iyidir (Cepeda ve ark., 2006), araya giren uyku da yardım eder (Mazza ve ark., 2016).
 * 2. Bilinemeyen kart hemen beklemede kalır; o oturumda bir kez hatırlanınca takvime girer
 *    (Vaughn, Dunlosky ve Rawson, 2016: ilk gün daha çok kez bilmenin getirisi, sonraki günlerdeki
 *    yeniden öğrenmelerden sonra kaybolur).
 * 3. Emin olunup yanılınan kart ertesi gün yoklanır: düzeltme unutulursa eski yanlış geri gelir
 *    (Butler, Fazio ve Marsh, 2011). Sürenin bir gün olması bizim seçimimizdir.
 */
export function step(f: FSRS, m: Memory, at: Date, a: Answer, cardId: string): Memory {
  const day = studyDay(at);
  const elapsed = m.last ? Math.max(0, day - studyDay(m.last)) : 0;
  const before = m.reps > 0 ? { stability: m.stability, difficulty: m.difficulty } : null;
  const after = f.next_state(before, elapsed, a.rating);
  const sureErrorDay = a.rating === 1 && a.confidence === 3 ? day : m.sureErrorDay;
  const base = { ...after, last: at, reps: m.reps + 1, sureErrorDay };
  if (a.rating === 1) {
    const learned = m.state === State.Review;
    return {
      ...base,
      state: learned || m.state === State.Relearning ? State.Relearning : State.Learning,
      due: at,
      lapses: m.lapses + (learned ? 1 : 0),
    };
  }
  const days = sureErrorDay === day ? 1 : interval(f, before, elapsed, a.rating, after.stability, cardId, m.reps);
  return { ...base, state: State.Review, due: studyDayStart(day + days), lapses: m.lapses };
}

/** Hatırlama olasılığının hedefe ineceği gün; zor ≤ normal ≤ kolay sırası korunur */
function interval(
  f: FSRS,
  before: { stability: number; difficulty: number } | null,
  elapsed: number,
  rating: 2 | 3 | 4,
  stability: number,
  cardId: string,
  reps: number,
): number {
  const raw = (s: number) => f.next_interval(s, elapsed);
  let days: number = raw(stability);
  if (rating === 2) days = Math.min(days, raw(f.next_state(before, elapsed, 3).stability));
  if (days < 3) return days;
  // Aynı gün öğrenilen kartlar hep birlikte dönmesin diye küçük bir oynama; karta bağlı, bu yüzden
  // düğmede yazan süre ile gerçekleşen süre aynıdır
  const { min_ivl, max_ivl } = get_fuzz_range(days, elapsed, MAX_INTERVAL);
  return Math.floor(hash01(`${cardId}|${reps}`) * (max_ivl - min_ivl + 1)) + min_ivl;
}

/**
 * Bir kartın tüm tekrarlarını zaman sırasıyla oynatır.
 * Durum dosyada tutulmaz; her yüklemede olaylardan yeniden hesaplanır.
 */
export function replay(f: FSRS, reviews: ReviewEvent[], cardId = reviews[0]?.cardId ?? ''): Memory {
  let m = FRESH;
  for (const r of reviews) {
    // Cihaz saatleri farklıysa geriye giden zamanı ileri al
    const t = Math.max(new Date(r.ts).getTime(), m.last?.getTime() ?? 0);
    m = step(f, m, new Date(t), r, cardId);
  }
  return m;
}

/** Bir hatırlama denemesi: hesabın beklediği olasılık ve gerçekte ne olduğu */
export interface Trial {
  ts: string;
  expected: number;
  ok: boolean;
}

/** Kartın günler sonra yapılan denemeleri; hesabın tutup tutmadığını ölçmek için */
export function trials(f: FSRS, reviews: ReviewEvent[]): Trial[] {
  const out: Trial[] = [];
  let m = FRESH;
  for (const r of reviews) {
    const at = new Date(Math.max(new Date(r.ts).getTime(), m.last?.getTime() ?? 0));
    if (m.last && studyDay(at) > studyDay(m.last)) out.push({ ts: r.ts, expected: recallAt(f, m, at), ok: r.rating >= 2 });
    m = step(f, m, at, r, r.cardId);
  }
  return out;
}

/** Kart şimdi sorulmalı mı? Vade, çalışma gününün başına yazıldığı için saat karşılaştırması yeter. */
export function isDue(s: CardState, now: Date): boolean {
  return !s.isNew && !s.suspended && s.fsrs.due <= now;
}

/** Son denemede bilinemedi ve o zamandan beri bir kez olsun hatırlanmadı */
const missed = (m: Memory) => m.state === State.Learning || m.state === State.Relearning;

/**
 * Bilinemeyen kartta cevabı az önce okumuş olmak hatırlamak sayılmaz (hesap o an %100 derdi):
 * olasılık en erken ertesi güne göre verilir.
 */
function recallAt(f: FSRS, m: Memory, at: Date): number {
  if (!m.last) return 0;
  return f.forgetting_curve(Math.max(missed(m) ? 1 : 0, studyDay(at) - studyDay(m.last)), m.stability);
}

/** Verilen anda hatırlama olasılığı (0–1); yıldızın parlaklığı ve karadeliğe uzaklığı */
export function recallNow(s: CardState, f: FSRS, at: Date): number {
  return s.isNew ? 0 : recallAt(f, s.fsrs, at);
}

export interface Preview {
  /** Kaç gün sonra sorulacak; 0: bu oturumda yeniden */
  days: number;
  stability: number;
}

/** Not düğmelerinin her biri ne yapar */
export function preview(f: FSRS, s: CardState, now: Date, confidence?: 1 | 2 | 3): Record<1 | 2 | 3 | 4, Preview> {
  const of = (rating: 1 | 2 | 3 | 4): Preview => {
    const m = step(f, s.fsrs, now, { rating, confidence }, s.card.id);
    return { days: rating === 1 ? 0 : studyDay(m.due) - studyDay(now), stability: m.stability };
  };
  return { 1: of(1), 2: of(2), 3: of(3), 4: of(4) };
}

/** Tekrarlanabilir rastgelelik (testler ve kararlı oturumlar için) */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Merakı yüksek alanlara giden yeni kart oranı; kalanı keşif (genişlik korunur). Tasarım seçimi, ölçülmüş bir oran değil */
export const CURIOSITY_SHARE = 0.7;

/** Yeni kartların bu kadarı zaten bilinsin: kalanı gerçekten yeni bilgi olur. Tasarım seçimi */
export const TARGET_KNOWN = 0.35;

/** Havuzda hedefe en uygun zorluktaki ilk kartın sırası; arada bir başka düzey de gelir */
function pickLevel(pool: CardState[], rng: () => number, known?: Record<1 | 2 | 3, number>): number {
  if (!known) return 0;
  const levels = [...new Set(pool.map((s) => s.card.level ?? 2))];
  if (levels.length < 2) return 0;
  const weights = levels.map((l) => 1 / (0.08 + Math.abs(known[l] - TARGET_KNOWN)));
  let x = rng() * weights.reduce((a, b) => a + b, 0);
  let i = 0;
  while (i < levels.length - 1 && x >= weights[i]) x -= weights[i++];
  return pool.findIndex((s) => (s.card.level ?? 2) === levels[i]);
}

/**
 * Yeni kart seçimi:
 * 1. Okumalardan çıkarılan kartlar önce gelir (kendi okuduğun şey).
 * 2. Kalan yerlerin yaklaşık %70'i merak puanına göre ağırlıklı (ağırlık = merak²),
 *    %30'u alanlar arasında eşit olasılıkla seçilir.
 * Alan içinde zorluk, ön test sonuçlarına göre ayarlanır: ne çok kolay ne çok zor
 * (bilme olasılığı TARGET_KNOWN'a en yakın düzey). Aynı düzeyde deste sırası korunur.
 */
export function pickNewCards(
  candidates: CardState[],
  n: number,
  domainCuriosity: Partial<Record<Domain, number>>,
  rng: () => number,
  knownByLevel?: Record<1 | 2 | 3, number>,
): CardState[] {
  if (n <= 0) return [];
  const order = (a: CardState, b: CardState) =>
    a.card.createdAt.localeCompare(b.card.createdAt) || a.card.id.localeCompare(b.card.id);

  const fromReadings = candidates.filter((s) => s.card.source?.readingId).sort(order);
  const picked = fromReadings.slice(0, n);
  if (picked.length >= n) return picked;

  const pools = new Map<Domain, CardState[]>();
  for (const s of candidates.filter((c) => !c.card.source?.readingId).sort(order)) {
    const list = pools.get(s.card.domain) ?? [];
    list.push(s);
    pools.set(s.card.domain, list);
  }

  while (picked.length < n && pools.size > 0) {
    const domains = [...pools.keys()];
    let chosen: Domain;
    if (rng() < CURIOSITY_SHARE) {
      const weights = domains.map((d) => (domainCuriosity[d] ?? 2) ** 2);
      const total = weights.reduce((a, b) => a + b, 0);
      let x = rng() * total;
      let i = 0;
      while (i < domains.length - 1 && x >= weights[i]) {
        x -= weights[i];
        i++;
      }
      chosen = domains[i];
    } else {
      chosen = domains[Math.floor(rng() * domains.length)];
    }
    const pool = pools.get(chosen)!;
    picked.push(pool.splice(pickLevel(pool, rng, knownByLevel), 1)[0]);
    if (pool.length === 0) pools.delete(chosen);
  }
  return picked;
}

/**
 * Karma çalışma: aynı alandan iki kart art arda gelmesin.
 * Her adımda, bir öncekinden farklı alandaki en öndeki öğe seçilir.
 */
export function interleave<T>(items: T[], key: (t: T) => string): T[] {
  const rest = [...items];
  const out: T[] = [];
  while (rest.length) {
    const prev = out.length ? key(out[out.length - 1]) : null;
    let idx = rest.findIndex((it) => key(it) !== prev);
    if (idx === -1) idx = 0;
    out.push(rest.splice(idx, 1)[0]);
  }
  return out;
}

export interface QueueItem {
  cardId: string;
  domain: Domain;
  isNew: boolean;
}

export interface SessionOptions {
  now: Date;
  scheduler: FSRS;
  /** Bugün için kalan yeni kart hakkı */
  newRemaining: number;
  domainCuriosity: Partial<Record<Domain, number>>;
  knownByLevel?: Record<1 | 2 | 3, number>;
  rng: () => number;
  /** Turdaki en çok kart */
  limit?: number;
}

/**
 * Bir turdaki en çok kart (kart başına 25 saniyeyle 10–15 dakika). Uzun bir aradan sonra yüzlerce kart tek oturuma
 * yığılmasın; kalanlar sonraki tura kalır.
 */
export const TOUR = 30;

/** Vakit darsa ya da uzun bir aradan dönülüyorsa: başlaması kolay bir tur. Sayı bizim seçimimiz */
export const SHORT_TOUR = 10;

/** Bu turda kaç tekrar, kaç yeni kart var; tekrarlar bitmeden yeni kart eklenmez */
export function tourSize(due: number, fresh: number, limit = TOUR): { reviews: number; fresh: number } {
  const reviews = Math.min(due, limit);
  return { reviews, fresh: Math.min(fresh, limit - reviews) };
}

/**
 * Sözü verilmiş kart: son denemede bilinemedi (“sonraki turda”) ya da emin olunup yanıldı (“yarın yine”).
 * Birikme varken de turda yeri ayrılır; yoksa daha çok unutulmuşların arkasında günlerce beklerdi.
 */
export function promised(m: Memory): boolean {
  return missed(m) || (!!m.last && m.sureErrorDay === studyDay(m.last));
}

/**
 * Oturum: sözü verilenler, en çok unutulmuş tekrarlar ve merak ağırlıklı yeni kartlar; alanlar karışık.
 * Sıra yalnızca birikme varken önemlidir. 237 kartla, 60 ve 180 gün aradan sonra dört sıra denendi:
 * az çalışılan günlerde en çok bilgiyi bu sıra korudu, günde 30 kartta fark kalmadı. On binlerce
 * kartlık destelerde başka sıralar daha verimli olabilir.
 */
export function buildSession(states: CardState[], opts: SessionOptions): QueueItem[] {
  const today = studyDay(opts.now);
  const all = states
    .filter((s) => isDue(s, opts.now))
    .map((s) => ({ s, recall: recallNow(s, opts.scheduler, opts.now), rank: promised(s.fsrs) ? 0 : 1 }))
    .sort((a, b) => a.rank - b.rank || a.recall - b.recall)
    .map((x) => x.s);
  const size = tourSize(all.length, opts.newRemaining, opts.limit);
  const picked = all.slice(0, size.reviews);
  // Az önce bilinemeyen kart turun başında sorulursa hatırlama değil yankı olur: araya başka kartlar girsin
  const hot = picked.filter((s) => studyDay(s.fsrs.last!) === today);
  const rest = picked.filter((s) => studyDay(s.fsrs.last!) !== today);
  const due = [...rest.slice(0, REQUEUE_GAP), ...hot, ...rest.slice(REQUEUE_GAP)];
  const fresh = pickNewCards(
    states.filter((s) => s.isNew && !s.suspended),
    size.fresh,
    opts.domainCuriosity,
    opts.rng,
    opts.knownByLevel,
  );

  const toItem = (s: CardState): QueueItem => ({ cardId: s.card.id, domain: s.card.domain, isNew: s.isNew });
  const reviews = due.map(toItem);
  const news = fresh.map(toItem);

  // Yeni kartları tekrarların arasına eşit aralıklarla yerleştir
  const total = reviews.length + news.length;
  const newSlots = new Set(news.map((_, k) => Math.floor(((k + 0.5) * total) / news.length)));
  const merged: QueueItem[] = [];
  let r = 0;
  let n = 0;
  for (let i = 0; i < total; i++) {
    merged.push(newSlots.has(i) ? news[n++] : reviews[r++]);
  }
  return interleave(merged, (q) => q.domain);
}

/**
 * Bilinemeyen kart kaç kart sonra yeniden gelsin? Oturum içindeki ara uzadıkça hatırlamak zorlaşır ve
 * daha çok işe yarar (Pyc ve Rawson, 2009). Sayı bizim seçimimiz: 8 kart yaklaşık beş dakikadır.
 */
export const REQUEUE_GAP = 8;
/** Araya bu kadar kart girmeyecekse yeniden sormak ezber değil yankı olur; kart sonraki oturuma kalır */
export const MIN_REQUEUE_GAP = 2;
export const MAX_REPEATS_PER_SESSION = 3;

/** Bilinemeyen kartı sıraya yeniden ekler; yeterli ara kalmadıysa sırayı değiştirmez */
export function requeue<T>(queue: T[], currentIndex: number, item: T): T[] {
  const left = queue.length - currentIndex - 1;
  if (left < MIN_REQUEUE_GAP) return queue;
  const q = [...queue];
  q.splice(currentIndex + 1 + Math.min(left, REQUEUE_GAP), 0, item);
  return q;
}
