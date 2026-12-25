/** Laboratuvar için yapay çalışma geçmişi: uygulamanın kendi hesabıyla günler boyu çalışan bir kullanıcı */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { AppEvent, Card, Guide } from '../../src/lib/schema.ts';
import { derive } from '../../src/lib/state.ts';
import { isDue, mulberry32, recallNow } from '../../src/lib/srs.ts';

const DAY = 86_400_000;

export interface HistoryOptions {
  /** Kaç gün önce başladı */
  days: number;
  /** Geçmişin bittiği an */
  end: Date;
  seed?: number;
  newPerDay?: number;
  /** Hiç çalışılmayan günlerin oranı */
  skip?: number;
  device?: string;
  guides?: Guide[];
}

export function makeHistory(cards: Card[], o: HistoryOptions): AppEvent[] {
  const rnd = mulberry32(o.seed ?? 7);
  const events: AppEvent[] = [];
  let n = 0;
  const push = (ts: number, e: Record<string, unknown>) =>
    events.push({ ...e, id: `lab${String(++n).padStart(8, '0')}`, ts: new Date(ts).toISOString(), device: o.device ?? 'laptop' } as AppEvent);

  for (let d = o.days; d >= 1; d--) {
    if (rnd() < (o.skip ?? 0.15)) continue;
    const at = o.end.getTime() - d * DAY;
    const s = derive(cards, events);
    const when = new Date(at);
    const due = s.states
      .filter((x) => isDue(x, when))
      .sort((a, b) => recallNow(a, s.scheduler, when) - recallNow(b, s.scheduler, when))
      .slice(0, 40);
    due.forEach((x, i) => {
      const ok = rnd() < recallNow(x, s.scheduler, when);
      push(at + i * 25_000, {
        type: 'tekrar',
        cardId: x.card.id,
        phase: 'tekrar',
        rating: ok ? (rnd() < 0.2 ? 2 : rnd() < 0.85 ? 3 : 4) : 1,
        confidence: ok ? (rnd() < 0.7 ? 3 : 2) : rnd() < 0.2 ? 3 : 1,
        typed: ok ? x.card.answer : 'yanlış',
        ms: 9000 + Math.round(rnd() * 20_000),
      });
      if (!ok) push(at + due.length * 25_000 + i * 20_000, { type: 'tekrar', cardId: x.card.id, phase: 'tekrar', rating: 3, confidence: 2, typed: x.card.answer, ms: 8000 });
    });
    const fresh = s.states.filter((x) => x.isNew);
    for (let i = 0; i < (o.newPerDay ?? 8) && fresh.length; i++) {
      const [x] = fresh.splice(Math.floor(rnd() * fresh.length), 1);
      const known = rnd() < 0.3;
      const t = at + 1_800_000 + i * 45_000;
      push(t, { type: 'tekrar', cardId: x.card.id, phase: 'ontest', rating: known ? 3 : 1, curiosity: 1 + Math.floor(rnd() * 3), confidence: known ? 3 : 1, ms: 24_000 });
      if (!known) push(t + 400_000, { type: 'tekrar', cardId: x.card.id, phase: 'tekrar', rating: rnd() < 0.85 ? 3 : 1, confidence: 2, ms: 9000 });
    }
    if (d % 6 === 0) push(at + 5_000_000, { type: 'oyun', game: (['zaman', 'nerede', 'yakin-plan'] as const)[d % 3], score: Math.floor(rnd() * 6), max: 6 });
  }

  const items = (o.guides ?? []).flatMap((g) => g.items).filter((i) => i.kind === 'kitap');
  [2, 9, 17, 26, 38].filter((d) => d < o.days).forEach((d, i) => {
    const it = items[i * 3];
    const ts = o.end.getTime() - d * DAY;
    push(ts, {
      type: 'okuma',
      reading: {
        id: `okuma-lab${i}`,
        title: it?.title ?? `Örnek kitap ${i + 1}`,
        author: it?.author ?? 'Örnek Yazar',
        kind: 'kitap',
        date: new Date(ts).toISOString().slice(0, 10),
        notes: i % 2 ? '' : 'Aklımda kalan: ana fikir ve iki örnek.',
        ...(it ? { guideId: it.id } : {}),
      },
    });
  });
  return events.sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
}

/**
 * Laboratuvarın depo şablonlarını baştan kurar: `yeni` (hiç çalışılmamış), `dolu` (45 gün düzenli),
 * `uzun-ara` (üç ay düzenli, sonra 50 gün boş). Deste ve rehber gerçektir, geçmiş yapaydır: kişisel kayıt kopyalanmaz.
 */
export function makeTemplates(to: string, data = 'veri', now = new Date()): string[] {
  if (!existsSync(path.join(data, 'kartlar'))) return [];
  const read = <T>(kind: string): T[] =>
    readdirSync(path.join(data, kind))
      .filter((f) => f.endsWith('.json'))
      .map((f) => JSON.parse(readFileSync(path.join(data, kind, f), 'utf8')) as T);
  const cards = read<Card[]>('kartlar').flat();
  const guides = read<Guide>('rehber');
  const templates: Record<string, HistoryOptions | null> = {
    yeni: null,
    dolu: { days: 45, end: now, guides },
    'uzun-ara': { days: 90, end: new Date(now.getTime() - 50 * DAY), guides },
  };
  for (const [name, o] of Object.entries(templates)) {
    const dir = path.join(to, name);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(path.join(dir, 'kayit'), { recursive: true });
    for (const kind of ['kartlar', 'rehber']) cpSync(path.join(data, kind), path.join(dir, kind), { recursive: true });
    for (const [file, text] of Object.entries(o ? toFiles(makeHistory(cards, o)) : {})) writeFileSync(path.join(dir, file), text);
  }
  return Object.keys(templates);
}

/** Olayları cihazın aylık dosyalarına böler: { "kayit/2026-12-laptop.jsonl": "…" } */
export function toFiles(events: AppEvent[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of events) {
    const p = `kayit/${e.ts.slice(0, 7)}-${e.device}.jsonl`;
    out[p] = `${out[p] ?? ''}${JSON.stringify(e)}\n`;
  }
  return out;
}
