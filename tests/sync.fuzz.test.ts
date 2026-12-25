import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GithubStore } from '../src/store/github';
import { SyncEngine, memoryKV, type KV } from '../src/store/sync';
import { FakeGitHub, json } from './fakeGithub';
import { card } from './helpers';

/** Tekrarlanabilir rastgelelik: başarısız tohum aynı adımları yeniden üretir */
function dice(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** Ara sıra dolan tarayıcı deposu: okumak çalışır, yazmak hata verir */
function smallKV(): KV & { full: boolean } {
  const kv = memoryKV();
  const box = {
    full: false,
    get: kv.get,
    async set(key: string, value: unknown) {
      if (box.full) throw new Error('dolu');
      await kv.set(key, value);
    },
    async update<T>(key: string, fn: (old: T | undefined) => T) {
      if (box.full) throw new Error('dolu');
      await kv.update(key, fn);
    },
  };
  return box;
}

const lines = (gh: FakeGitHub) =>
  [...gh.files].filter(([p]) => p.startsWith('kayit/')).flatMap(([, f]) => f.content.split('\n').filter(Boolean));

/**
 * Arızalı bir gün: kopan istekler, kaybolan yanıtlar, eski listeler, depoda geri alınan ve silinen dosyalar, dolan
 * tarayıcı deposu, yenilenen token, adı değişen cihaz
 */
async function badDay(seed: number, steps: number) {
  const rnd = dice(seed);
  const pick = <T,>(list: readonly T[]) => list[Math.floor(rnd() * list.length)];
  const gh = new FakeGitHub();
  gh.put('kartlar/tarih.json', JSON.stringify([card('tarih-0001')]));
  let chaos = true;
  const listings: string[] = [];
  const fetcher = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (!chaos) return gh.fetch(input, init);
    const d = rnd();
    if (d < 0.05) throw new TypeError('istek gitmedi');
    if (d < 0.08) return json(502, {});
    if (d < 0.1) return json(429, { message: 'rate limit' });
    if (init?.method === 'PUT') {
      // GitHub’ın, artık var olmayan bir dosyanın eski sürümünü yazmaya ne diyeceği belgelenmemiş
      const path = decodeURIComponent(String(input).split('/contents/')[1]);
      if (JSON.parse(String(init.body)).sha && !gh.files.has(path)) return json(pick([404, 409, 422]), {});
    }
    const res = await gh.fetch(input, init);
    if (init?.method === 'PUT' && rnd() < 0.12) throw new TypeError('uygulandı ama yanıt gelmedi');
    if (String(input).includes('/git/trees/')) {
      const body = await res.text();
      listings.push(body);
      return new Response(rnd() < 0.2 ? pick(listings.slice(-4)) : body, { status: 200 });
    }
    return res;
  };
  // Üçüncü cihaz birincinin adını taşıyor: ikisi aynı dosyaya yazar
  const names = ['telefon', 'laptop', 'telefon'];
  const kvs = names.map(smallKV);
  const open = async (i: number, previous?: SyncEngine) => {
    const e = new SyncEngine(new GithubStore({ repo: 'ben/veri', token: 'gizli' }, fetcher), names[i], kvs[i], previous);
    await e.init();
    previous?.stop();
    return e;
  };
  const tick = () => new Promise((r) => setImmediate(r));
  const engines = await Promise.all(names.map((_, i) => open(i)));
  const recorded = new Set<string>();
  const running: Promise<void>[] = [];
  const record = (e: SyncEngine, note: string) => recorded.add(e.record({ type: 'isaret', cardId: 'tarih-0001', note })!.id);
  const history = new Map<string, string[]>();
  /** Geri alınan dosyadan sonra henüz eşitlenmemiş cihazlar: o sırada kapanırlarsa kayıp gerçekten geri getirilemez */
  const owing = new Set<number>();

  for (let n = 0; n < steps; n++) {
    const i = Math.floor(rnd() * names.length);
    const r = rnd();
    for (const [p, f] of gh.files) {
      const h = history.get(p) ?? [];
      if (h.at(-1) !== f.content) history.set(p, [...h, f.content]);
    }
    if (r < 0.45) record(engines[i], `adım ${n}`);
    else if (r < 0.82) {
      const p = engines[i].sync().then(() => void (engines[i].status.state === 'hazir' && owing.delete(i)));
      running.push(p);
      if (rnd() < 0.6) await p;
    } else if (r < 0.87) {
      await tick();
      // Cevap saklanamıyorsa tarayıcı kapatmadan önce sorar; uyarı yoksa kapatmak güvenli olmalı
      if (owing.size || engines[i].status.noStorage) continue;
      engines[i] = await open(i); // uygulama kapanıp açıldı; eskisi arkada işini bitiriyor
    } else if (r < 0.9) {
      if (rnd() < 0.4) names[i] = pick(['telefon', 'laptop', 'cep', 'tablet']);
      engines[i] = await open(i, engines[i]); // token yenilendi ya da cihazın adı değişti
    } else if (r < 0.915) {
      kvs[i].full = !kvs[i].full;
    } else if (r < 0.94) {
      if (owing.size || kvs[i].full) continue;
      const tab = await open(i); // aynı tarayıcıda ikinci sekme
      record(tab, `sekme ${n}`);
      const send = async () => {
        await tab.sync();
        // Saklanamayan cevap varken sekme kapatılmaz: gidene dek yeniden dener
        while (tab.status.noStorage && tab.status.pending) await tab.sync();
      };
      running.push(send());
    } else {
      await Promise.all(running.splice(0));
      const path = pick([...gh.files.keys()].filter((p) => p.startsWith('kayit/')));
      if (!path) continue;
      const before = pick(history.get(path) ?? ['']);
      const lost = gh.files.get(path)!.content.split('\n').filter((l) => l && !before.includes(l));
      const kept = (l: string) => engines.some((e) => e.snapshot().events.some((x) => l.includes(x.id)));
      if (!lost.every(kept)) continue; // hiçbir cihazda kopyası yoksa kurtarılamaz: deneme dışı
      if (rnd() < 0.3 && lost.length === gh.files.get(path)!.content.split('\n').filter(Boolean).length) gh.files.delete(path);
      else gh.put(path, before);
      names.forEach((_, k) => owing.add(k));
    }
  }
  await Promise.all(running);
  chaos = false;
  for (const kv of kvs) kv.full = false;
  for (let k = 0; k < 4; k++) for (const e of engines) await e.sync();
  return { gh, engines, recorded };
}

describe('eşitleme, rastgele arızalarla', () => {
  beforeEach(() => {
    // Yeniden denemeler arasındaki bekleme denemeyi uzatmasın
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void) => setImmediate(fn)) as unknown as typeof setTimeout);
  });
  afterEach(() => vi.restoreAllMocks());

  // TOHUM: kaç gün, BAS: kaçıncı günden sonra. Geniş koşu parçalara bölünüp aynı anda yürütülebilir
  const first = Number(process.env.BAS ?? 0) + 1;
  it.each(Array.from({ length: Number(process.env.TOHUM ?? 40) }, (_, i) => first + i))('%i. gün: hiçbir cevap kaybolmaz, hiçbiri iki kez yazılmaz', async (seed) => {
    const { gh, engines, recorded } = await badDay(seed, 160);
    const ids = lines(gh).map((l) => (JSON.parse(l) as { id: string }).id);
    expect(recorded.size).toBeGreaterThan(40);
    expect([...recorded].filter((id) => !ids.includes(id))).toEqual([]);
    expect(ids).toHaveLength(new Set(ids).size);
    for (const e of engines) {
      expect(e.status).toMatchObject({ state: 'hazir', pending: 0 });
      expect(new Set(e.snapshot().events.map((x) => x.id))).toEqual(recorded);
    }
  });
});
