import { beforeEach, describe, expect, it } from 'vitest';
import { clockSkew, GithubStore } from '../src/store/github';
import { SyncEngine, memoryKV, type KV } from '../src/store/sync';
import { AuthError, b64decode, b64encode, mergeJsonl } from '../src/store/types';
import { FakeGitHub, json } from './fakeGithub';
import { card, review } from './helpers';

describe('mergeJsonl', () => {
  it('var olan olayları tekrar eklemez, satır sonunu düzeltir', () => {
    const a = review('a', '2026-10-01T00:00:00Z', 3);
    const b = review('a', '2026-10-02T00:00:00Z', 3);
    const once = mergeJsonl(JSON.stringify(a), [a, b]);
    expect(once.trim().split('\n')).toHaveLength(2);
    expect(mergeJsonl(once, [a, b])).toBe(once);
  });

  it('okuma olayını iç içe reading.id yüzünden yeniden eklemez', () => {
    const e = {
      type: 'okuma',
      reading: { id: 'okuma-abc', title: 'Kozmos', kind: 'kitap', date: '2026-10-30' },
      id: 'olay-1',
      ts: '2026-10-30T09:00:00Z',
      device: 'telefon',
    };
    const once = mergeJsonl('', [e]);
    expect(mergeJsonl(once, [e])).toBe(once);
  });

  it('Türkçe karakterleri base64 üzerinden bozmadan taşır', () => {
    const s = 'Çağdaş şiir — ığüşöç İĞÜŞÖÇ';
    expect(b64decode(b64encode(s))).toBe(s);
  });
});

describe('GitHub senkronu', () => {
  let gh: FakeGitHub;
  let store: GithubStore;

  beforeEach(() => {
    gh = new FakeGitHub();
    gh.put('kartlar/tarih.json', JSON.stringify([card('tarih-0001'), card('tarih-0002')]));
    gh.put('README.md', 'veri deposu');
    store = new GithubStore({ repo: 'ben/veri', token: 'gizli' }, gh.fetch);
  });

  it('kartları çeker, olayları cihaz dosyasına yazar', async () => {
    const engine = new SyncEngine(store, 'telefon', memoryKV());
    await engine.init();
    await engine.sync();
    expect(engine.snapshot().cards.map((c) => c.id)).toEqual(['tarih-0001', 'tarih-0002']);

    engine.record({ type: 'tekrar', cardId: 'tarih-0001', rating: 3, phase: 'ontest', curiosity: 2 });
    expect(engine.status.pending).toBe(1);
    await engine.sync();
    expect(engine.status.pending).toBe(0);
    expect(engine.status.state).toBe('hazir');

    const files = [...gh.files.keys()].filter((p) => p.startsWith('kayit/'));
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^kayit\/\d{4}-\d{2}-telefon\.jsonl$/);
    expect(engine.snapshot().events).toHaveLength(1);
  });

  it('değişmeyen dosyaları yeniden indirmez', async () => {
    const engine = new SyncEngine(store, 'telefon', memoryKV());
    await engine.init();
    await engine.sync();
    const blobsBefore = gh.calls.filter((c) => c.includes('/git/blobs/')).length;
    await engine.sync();
    const blobsAfter = gh.calls.filter((c) => c.includes('/git/blobs/')).length;
    expect(blobsAfter).toBe(blobsBefore);
    expect(blobsBefore).toBe(1); // README.md veri dosyası sayılmaz
  });

  it('dosya bu arada değiştiyse yeniden okur, birleştirir ve tekrar dener', async () => {
    const kv = memoryKV();
    const engine = new SyncEngine(store, 'telefon', kv);
    await engine.init();
    engine.record({ type: 'tekrar', cardId: 'tarih-0001', rating: 3, phase: 'ontest' });
    await engine.sync();

    // Başka bir sekme aynı dosyaya yazmış olsun
    const path = [...gh.files.keys()].find((p) => p.startsWith('kayit/'))!;
    const other = review('tarih-0002', new Date().toISOString(), 4, { device: 'telefon' });
    gh.put(path, gh.files.get(path)!.content + JSON.stringify(other) + '\n');

    engine.record({ type: 'tekrar', cardId: 'tarih-0001', rating: 3, phase: 'tekrar' });
    await engine.sync();
    expect(engine.status.pending).toBe(0);
    const lines = gh.files.get(path)!.content.trim().split('\n');
    expect(lines).toHaveLength(3);
    expect(gh.calls.some((c) => c.startsWith('GET /contents/'))).toBe(true);
  });

  it('iki cihaz kendi dosyalarına yazar, ikisi de diğerinin olaylarını görür', async () => {
    const phone = new SyncEngine(store, 'telefon', memoryKV());
    const laptop = new SyncEngine(store, 'laptop', memoryKV());
    await phone.init();
    await laptop.init();
    phone.record({ type: 'tekrar', cardId: 'tarih-0001', rating: 3, phase: 'ontest' });
    laptop.record({ type: 'tekrar', cardId: 'tarih-0002', rating: 2, phase: 'ontest' });
    await phone.sync();
    await laptop.sync();
    await phone.sync();
    expect(phone.snapshot().events).toHaveLength(2);
    expect(laptop.snapshot().events).toHaveLength(2);
  });

  it('çevrimdışıyken olaylar kuyrukta kalır ve kalıcıdır', async () => {
    const kv = memoryKV();
    const offline = new GithubStore({ repo: 'ben/veri', token: 'gizli' }, async () => {
      throw new TypeError('Failed to fetch');
    });
    const engine = new SyncEngine(offline, 'telefon', kv);
    await engine.init();
    engine.record({ type: 'tekrar', cardId: 'tarih-0001', rating: 3, phase: 'ontest' });
    await engine.sync();
    expect(engine.status.state).toBe('cevrimdisi');
    expect(engine.status.pending).toBe(1);

    // Uygulama yeniden açıldı, bağlantı geldi
    const back = new SyncEngine(new GithubStore({ repo: 'ben/veri', token: 'gizli' }, gh.fetch), 'telefon', kv);
    await back.init();
    expect(back.status.pending).toBe(1);
    await back.sync();
    expect(back.status.pending).toBe(0);
  });

  it('aynı anda açık iki sekme birbirinin bekleyen olaylarını silmez', async () => {
    const kv = memoryKV(); // iki sekme aynı IndexedDB'yi paylaşır
    const tabA = new SyncEngine(store, 'telefon', kv);
    const tabB = new SyncEngine(store, 'telefon', kv);
    await tabA.init();
    await tabB.init();
    tabA.record({ type: 'tekrar', cardId: 'tarih-0001', rating: 3, phase: 'ontest' });
    tabB.record({ type: 'tekrar', cardId: 'tarih-0002', rating: 3, phase: 'ontest' });
    await tabB.push(); // B gönderir; A'nın olayını da devralır

    // A gönderemeden kapandı; uygulama yeniden açıldı
    const reopened = new SyncEngine(store, 'telefon', kv);
    await reopened.init();
    await reopened.sync();
    const ids = reopened
      .snapshot()
      .events.map((e) => (e.type === 'tekrar' ? e.cardId : ''))
      .sort();
    expect(ids).toEqual(['tarih-0001', 'tarih-0002']);
    expect(reopened.status.pending).toBe(0);
  });

  it('bir sekmenin gönderimi diğerinin henüz gönderilmemiş olayını kuyruktan silmez', async () => {
    const kv = memoryKV();
    const tabA = new SyncEngine(store, 'telefon', kv);
    const tabB = new SyncEngine(store, 'telefon', kv);
    await tabA.init();
    await tabB.init();
    tabA.record({ type: 'tekrar', cardId: 'tarih-0001', rating: 3, phase: 'ontest' });
    tabB.record({ type: 'tekrar', cardId: 'tarih-0002', rating: 3, phase: 'ontest' });
    await tabA.push(); // A gönderdi; B gönderemeden kapandı

    const reopened = new SyncEngine(store, 'telefon', kv);
    await reopened.init();
    await reopened.sync();
    const ids = reopened
      .snapshot()
      .events.map((e) => (e.type === 'tekrar' ? e.cardId : ''))
      .sort();
    expect(ids).toEqual(['tarih-0001', 'tarih-0002']);
  });

  it('yanlış token anlaşılır bir hata verir', async () => {
    const bad = new GithubStore({ repo: 'ben/veri', token: 'yanlis' }, gh.fetch);
    await expect(bad.check()).rejects.toBeInstanceOf(AuthError);
    const engine = new SyncEngine(bad, 'telefon', memoryKV());
    await engine.init();
    await engine.sync();
    expect(engine.status.state).toBe('hata');
    expect(engine.status.message).toMatch(/Token/);
  });

  it('depoya erişim kalkınca önbellekteki kartlar silinmez, hata gösterilir', async () => {
    gh.put('kartlar/tarih.json', JSON.stringify([card('tarih-0001')]));
    const engine = new SyncEngine(new GithubStore({ repo: 'ben/veri', token: 'gizli', branch: 'main' }, gh.fetch), 'telefon', memoryKV());
    await engine.init();
    await engine.sync();
    expect(engine.snapshot().cards).toHaveLength(1);
    gh.hidden = true;
    await engine.sync();
    expect(engine.status.state).toBe('hata');
    expect(engine.snapshot().cards).toHaveLength(1);
    await expect(engine.redownload()).rejects.toThrow();
    expect(engine.snapshot().cards).toHaveLength(1);
  });

  it('depo boş görünürse var olan kartlar korunur', async () => {
    gh.put('kartlar/tarih.json', JSON.stringify([card('tarih-0001')]));
    const engine = new SyncEngine(new GithubStore({ repo: 'ben/veri', token: 'gizli' }, gh.fetch), 'telefon', memoryKV());
    await engine.init();
    await engine.sync();
    gh.files.clear();
    await engine.sync();
    expect(engine.status.state).toBe('hata');
    expect(engine.snapshot().cards).toHaveLength(1);
  });

  it('depo boşalmışken bekleyen cevap gönderilse de kartlar ve eski kayıtlar korunur', async () => {
    gh.put('kartlar/tarih.json', JSON.stringify([card('tarih-0001')]));
    gh.put('kayit/2026-10-laptop.jsonl', JSON.stringify(review('tarih-0001', '2026-10-01T09:00:00.000Z', 3)) + '\n');
    const engine = new SyncEngine(new GithubStore({ repo: 'ben/veri', token: 'gizli' }, gh.fetch), 'telefon', memoryKV());
    await engine.init();
    await engine.sync();
    gh.files.clear();
    engine.record({ type: 'isaret', cardId: 'tarih-0001', note: 'deneme' });
    await engine.sync();
    expect(engine.status.state).toBe('hata');
    expect(engine.snapshot().cards).toHaveLength(1);
    expect(engine.snapshot().events).toHaveLength(2);
  });

  it('kayıt dosyası depoda eskiye dönerse eksilen bütün kayıtlar yeniden gönderilir', async () => {
    gh.put('kartlar/tarih.json', JSON.stringify([card('tarih-0001')]));
    const theirs = 'kayit/2026-10-laptop.jsonl';
    const other = [1, 2].map((d) => review('tarih-0001', `2026-10-0${d}T09:00:00.000Z`, 3, { device: 'laptop' }));
    gh.put(theirs, other.map((e) => JSON.stringify(e)).join('\n') + '\n');
    const engine = new SyncEngine(new GithubStore({ repo: 'ben/veri', token: 'gizli' }, gh.fetch), 'telefon', memoryKV());
    await engine.init();
    for (const note of ['bir', 'iki', 'üç']) engine.record({ type: 'isaret', cardId: 'tarih-0001', note });
    await engine.sync();
    const mine = [...gh.files.keys()].find((p) => p.endsWith('-telefon.jsonl'))!;
    const full = gh.files.get(mine)!.content;
    expect(full.trim().split('\n')).toHaveLength(3);

    const count = (path: string) => gh.files.get(path)?.content.trim().split('\n').length;
    gh.put(mine, full.split('\n')[0] + '\n');
    gh.put(theirs, JSON.stringify(other[0]) + '\n');
    await engine.sync();
    expect(engine.status).toMatchObject({ state: 'hazir', pending: 0 });
    expect([count(mine), count(theirs)]).toEqual([3, 2]);
    expect(engine.snapshot().events).toHaveLength(5);

    gh.files.delete(mine);
    gh.files.delete(theirs);
    await engine.sync();
    expect([count(mine), count(theirs)]).toEqual([3, 2]);
    expect(engine.snapshot().events).toHaveLength(5);
    // Bilerek “yeniden indir” denirse depodaki olduğu gibi alınır
    gh.put(theirs, JSON.stringify(other[0]) + '\n');
    await engine.redownload();
    expect(count(theirs)).toBe(1);
    expect(engine.snapshot().events).toHaveLength(4);
  });

  it('adı değişen cihaz, eski adıyla yazdığı kayıtları da korur', async () => {
    const kv = memoryKV();
    const before = new SyncEngine(store, 'telefon', kv);
    await before.init();
    for (const note of ['bir', 'iki']) before.record({ type: 'isaret', cardId: 'tarih-0001', note });
    await before.sync();
    const path = [...gh.files.keys()].find((p) => p.endsWith('-telefon.jsonl'))!;
    const full = gh.files.get(path)!.content;

    const renamed = new SyncEngine(store, 'cep', kv);
    await renamed.init();
    gh.put(path, full.split('\n')[0] + '\n');
    await renamed.sync();
    expect(gh.files.get(path)!.content.trim().split('\n')).toHaveLength(2);
    expect([...gh.files.keys()].filter((p) => p.startsWith('kayit/'))).toEqual([path]);
  });

  it('bu sürümün tanımadığı kayıt da geri gönderilir, olduğu gibi; hesabı bozmaz', async () => {
    const path = 'kayit/2026-10-laptop.jsonl';
    const line = (e: object) => JSON.stringify({ ts: '2026-10-01T09:00:00.000Z', device: 'laptop', ...e });
    const known = line({ id: 'olay-0001', type: 'isaret', cardId: 'tarih-0001', note: 'x', yeniAlan: 7 });
    const unknown = line({ id: 'olay-0002', type: 'gelecekten', deger: { a: 1 } });
    gh.put(path, `${known}\n${unknown}\n`);
    const engine = new SyncEngine(store, 'telefon', memoryKV());
    await engine.init();
    await engine.sync();
    gh.files.delete(path);
    // Yeniden sıraya giren tanınmayan kayıt, gönderilene dek hesaba katılmaz
    const seen: number[] = [];
    engine.subscribe(() => seen.push(engine.snapshot().events.length));
    await engine.sync();
    expect(gh.files.get(path)!.content.trim().split('\n').map((l) => JSON.parse(l))).toEqual([JSON.parse(known), JSON.parse(unknown)]);
    expect(Math.max(...seen)).toBe(1);
  });

  it('bilinen dosya depodan silinmişse GitHub 404 dese de kayıt yeni dosyaya yazılır', async () => {
    const strict: typeof fetch = async (input, init) => {
      if (init?.method === 'PUT') {
        const path = decodeURIComponent(String(input).split('/contents/')[1]);
        if (JSON.parse(String(init.body)).sha && !gh.files.has(path)) return json(404, { message: 'Not Found' });
      }
      return gh.fetch(input as string, init);
    };
    const engine = new SyncEngine(new GithubStore({ repo: 'ben/veri', token: 'gizli' }, strict), 'telefon', memoryKV());
    await engine.init();
    engine.record({ type: 'isaret', cardId: 'tarih-0001', note: 'bir' });
    await engine.sync();
    const path = [...gh.files.keys()].find((p) => p.startsWith('kayit/'))!;
    gh.files.delete(path);
    engine.record({ type: 'isaret', cardId: 'tarih-0001', note: 'iki' });
    await engine.sync();
    expect(engine.status).toMatchObject({ state: 'hazir', pending: 0 });
    expect(gh.files.get(path)!.content.trim().split('\n')).toHaveLength(2);
  });

  it('okunamayacak bir kayıt hiç alınmaz', async () => {
    const engine = new SyncEngine(new GithubStore({ repo: 'ben/veri', token: 'gizli' }, gh.fetch), 'telefon', memoryKV());
    await engine.init();
    const reading = { id: 'okuma-1', title: 'Kozmos', kind: 'kitap', date: '20266-01-01' } as const;
    expect(engine.record({ type: 'okuma', reading })).toBeNull();
    expect(engine.status.pending).toBe(0);
    expect(engine.record({ type: 'okuma', reading: { ...reading, date: '2026-01-01' } })).not.toBeNull();
  });

  it('saat sapması durumda görünür, saat düzelince kalkar', async () => {
    let minutes = -600;
    const withClock = async (input: RequestInfo | URL, init?: RequestInit) => {
      const res = await gh.fetch(input, init);
      const headers = new Headers(res.headers);
      headers.set('x-ratelimit-reset', String(Math.round(Date.now() / 1000) + minutes * 60));
      return new Response(await res.text(), { status: res.status, headers });
    };
    const engine = new SyncEngine(new GithubStore({ repo: 'ben/veri', token: 'gizli' }, withClock), 'telefon', memoryKV());
    await engine.init();
    await engine.sync();
    expect(engine.status).toMatchObject({ state: 'hazir', wrongClock: true });
    minutes = 30;
    await engine.sync();
    expect(engine.status.wrongClock).toBe(false);
  });

  it('cihaz saatinin saptığı GitHub’ın sınır penceresinden anlaşılır', () => {
    const now = Date.parse('2026-12-24T20:00:00Z');
    const reset = (min: number) => String(now / 1000 + min * 60);
    expect(clockSkew(reset(30), now)).toBe(0);
    expect(clockSkew(reset(60), now)).toBe(0);
    expect(clockSkew(null, now)).toBe(0);
    expect(clockSkew(reset(-600), now)).toBeGreaterThan(0); // cihaz ileride
    expect(clockSkew(reset(24 * 60), now)).toBeLessThan(0); // cihaz geride
  });

  it('yanıt vermeyen istek sonraki eşitlemeleri kilitlemez', async () => {
    let hang = true;
    const slow: typeof fetch = (input, init) =>
      hang
        ? new Promise((_, no) => init!.signal!.addEventListener('abort', () => no(init!.signal!.reason)))
        : gh.fetch(input as string, init);
    const engine = new SyncEngine(new GithubStore({ repo: 'ben/veri', token: 'gizli' }, slow, { read: 30, write: 30 }), 'telefon', memoryKV());
    await engine.init();
    engine.record({ type: 'tekrar', cardId: 'tarih-0001', rating: 3, phase: 'ontest' });
    await engine.sync();
    expect(engine.status.state).toBe('cevrimdisi');
    hang = false;
    await engine.sync();
    expect(engine.status).toMatchObject({ state: 'hazir', pending: 0 });
  });

  it.each([
    ['ikincil istek sınırı', 403, { message: 'You have exceeded a secondary rate limit.' }],
    ['sunucu hatası', 502, {}],
  ])('%s izin hatası sayılmaz; kayıt bekler ve sonra gider', async (_, status, body) => {
    let broken = true;
    const flaky: typeof fetch = async (input, init) =>
      broken && init?.method === 'PUT' ? json(status, body) : gh.fetch(input as string, init);
    const engine = new SyncEngine(new GithubStore({ repo: 'ben/veri', token: 'gizli' }, flaky), 'telefon', memoryKV());
    await engine.init();
    engine.record({ type: 'tekrar', cardId: 'tarih-0001', rating: 3, phase: 'ontest' });
    await engine.sync();
    expect(engine.status).toMatchObject({ state: 'gecici', pending: 1 });
    expect(engine.status.message).not.toMatch(/izin/);
    broken = false;
    await engine.sync();
    expect(engine.status).toMatchObject({ state: 'hazir', pending: 0 });
  });

  it('tarayıcı depolamaya izin vermese de uygulama açılır, cevaplar GitHub’a gider ve kullanıcı uyarılır', async () => {
    const no = async () => {
      throw new DOMException('kapalı', 'InvalidStateError');
    };
    const engine = new SyncEngine(store, 'telefon', { get: no, set: no, update: no });
    await engine.init();
    engine.record({ type: 'tekrar', cardId: 'tarih-0001', rating: 3, phase: 'ontest' });
    await engine.sync();
    expect(engine.snapshot().cards).toHaveLength(2);
    expect(engine.status).toMatchObject({ state: 'hazir', pending: 0, noStorage: true });
    expect([...gh.files.keys()].filter((p) => p.startsWith('kayit/'))).toHaveLength(1);
  });

  /** Dolu depo: okumak çalışır, yazmak hata verir */
  function fullKV(): KV & { full: boolean; data: Map<string, unknown> } {
    const kv = memoryKV();
    const box = {
      ...kv,
      full: true,
      async set(key: string, value: unknown) {
        if (box.full) throw new DOMException('dolu', 'QuotaExceededError');
        await kv.set(key, value);
      },
      async update<T>(key: string, fn: (old: T | undefined) => T) {
        if (box.full) throw new DOMException('dolu', 'QuotaExceededError');
        await kv.update(key, fn);
      },
    };
    return box;
  }

  it('dolu depoda uyarı, cevap saklanana ya da gönderilene dek kalkmaz', async () => {
    const kv = fullKV();
    let offline = true;
    const flaky: typeof fetch = async (input, init) => {
      if (offline) throw new TypeError('Failed to fetch');
      return gh.fetch(input as string, init);
    };
    const engine = new SyncEngine(new GithubStore({ repo: 'ben/veri', token: 'gizli' }, flaky), 'telefon', kv);
    await engine.init();
    expect(engine.status.noStorage).toBeFalsy();
    engine.record({ type: 'isaret', cardId: 'tarih-0001', note: 'bir' });
    await engine.sync(); // kuyruğu okur ama gönderemez
    expect(engine.status).toMatchObject({ state: 'cevrimdisi', pending: 1, noStorage: true });
    kv.full = false;
    engine.record({ type: 'isaret', cardId: 'tarih-0001', note: 'iki' });
    await engine.sync();
    expect(engine.status).toMatchObject({ pending: 2, noStorage: undefined });
    expect(kv.data.get('outbox:github:ben/veri')).toHaveLength(2);
    offline = false;
    await engine.sync();
    expect(engine.status).toMatchObject({ state: 'hazir', pending: 0 });
  });

  it('token yenilenince bekleyen cevaplar yeni bağlantıya geçer, tarayıcı saklayamamış olsa da', async () => {
    const kv = fullKV();
    const old = new SyncEngine(new GithubStore({ repo: 'ben/veri', token: 'eski' }, gh.fetch), 'telefon', kv);
    await old.init();
    old.record({ type: 'isaret', cardId: 'tarih-0001', note: 'bir' });
    await old.sync();
    expect(old.status).toMatchObject({ state: 'hata', pending: 1, stuck: expect.any(String), noStorage: true });

    const fresh = new SyncEngine(store, 'telefon', kv, old);
    expect(fresh.status).toMatchObject({ state: 'hazir', pending: 1, noStorage: true });
    expect(fresh.status.stuck).toBeUndefined();
    expect(fresh.snapshot().events).toHaveLength(1);
    old.record({ type: 'isaret', cardId: 'tarih-0001', note: 'tam o sırada' });
    await fresh.init();
    old.stop();
    await fresh.sync();
    expect(fresh.status).toMatchObject({ state: 'hazir', pending: 0 });
    expect(fresh.snapshot().events).toHaveLength(2);
    expect([...gh.files].find(([p]) => p.startsWith('kayit/'))![1].content.trim().split('\n')).toHaveLength(2);

    // Başka bir depoya geçilirse eskisinin cevapları oraya taşınmaz
    const elsewhere = new SyncEngine(new GithubStore({ repo: 'ben/baska', token: 'gizli' }, gh.fetch), 'telefon', kv, old);
    expect(elsewhere.status.pending).toBe(0);
  });

  it('cihazdan çıkılınca süren eşitleme silinen verileri geri yazmaz', async () => {
    const kv = memoryKV();
    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const slow: typeof fetch = async (input, init) => {
      if (String(input).includes('/git/blobs/')) await gate;
      return gh.fetch(input as string, init);
    };
    const engine = new SyncEngine(new GithubStore({ repo: 'ben/veri', token: 'gizli' }, slow), 'telefon', kv);
    await engine.init();
    engine.record({ type: 'isaret', cardId: 'tarih-0001', note: 'bir' });
    const running = engine.sync();
    await new Promise((r) => setTimeout(r, 20));
    engine.stop();
    kv.data.clear();
    release();
    await running;
    expect(engine.snapshot().cards).toHaveLength(2);
    expect([...kv.data.keys()]).toEqual([]);
  });

  it('son eşitlemenin zamanı sonraki açılışta da bilinir', async () => {
    const kv = memoryKV();
    const first = new SyncEngine(store, 'telefon', kv);
    await first.init();
    expect(first.status.previousSync).toBeUndefined();
    await first.sync();
    const later = new SyncEngine(store, 'telefon', kv);
    await later.init();
    expect(later.status.lastSync).toBeUndefined(); // bu oturumda henüz eşitlenmedi
    expect(later.status.previousSync).toBe(first.status.lastSync);
  });

  it('yeni cihazda kayıtlar inmeden kartlar gösterilmez: çalışılmış kart “yeni” sayılmasın', async () => {
    const log = 'kayit/2026-10-telefon.jsonl';
    gh.put(log, JSON.stringify(review('tarih-0001', '2026-10-01T10:00:00Z', 3)) + '\n');
    let broken = true;
    const flaky: typeof fetch = async (input, init) =>
      broken && String(input).endsWith(gh.files.get(log)!.sha) ? json(502, {}) : gh.fetch(input as string, init);
    const kv = memoryKV();
    const engine = new SyncEngine(new GithubStore({ repo: 'ben/veri', token: 'gizli' }, flaky), 'laptop', kv);
    await engine.init();
    await engine.sync();
    expect(engine.status.state).toBe('gecici');
    expect(engine.snapshot().cards).toEqual([]);

    // Bu arada giden bir cevap “hazır” dedirtmez: eksikler de iner
    engine.record({ type: 'ayar', key: 'newPerDay', value: 5 });
    await engine.push();
    expect(engine.status.state).toBe('gecici');
    broken = false;
    engine.record({ type: 'ayar', key: 'newPerDay', value: 6 });
    await engine.push();
    expect(engine.status).toMatchObject({ state: 'hazir', pending: 0 });
    expect(engine.snapshot().cards).toHaveLength(2);
    expect(engine.snapshot().events.filter((e) => e.type === 'tekrar')).toHaveLength(1);
  });

  it('kullanıcıyı bekleyen hata, yeniden deneme sürerken de görünür; eşitlenince kalkar', async () => {
    const engine = new SyncEngine(store, 'telefon', memoryKV());
    await engine.init();
    gh.token = 'yenisi';
    await engine.sync();
    expect(engine.status).toMatchObject({ state: 'hata', stuck: expect.stringMatching(/süresi dolmuş/) });
    const seen: Array<string | undefined> = [];
    engine.subscribe(() => seen.push(engine.status.stuck));
    gh.token = 'gizli';
    await engine.sync();
    expect(seen[0]).toMatch(/süresi dolmuş/);
    expect(engine.status.stuck).toBeUndefined();
  });

  it('dosyalardan biri inemezse ötekiler yine görünür; yeniden indirme yarıda kalırsa kartlar durur', async () => {
    gh.put('kartlar/bilim.json', JSON.stringify([card('bilim-0001')]));
    const bad = gh.files.get('kartlar/tarih.json')!.sha;
    let broken = true;
    const flaky: typeof fetch = async (input, init) =>
      broken && String(input).endsWith(bad) ? json(500, {}) : gh.fetch(input as string, init);
    const engine = new SyncEngine(new GithubStore({ repo: 'ben/veri', token: 'gizli' }, flaky), 'telefon', memoryKV());
    await engine.init();
    await engine.sync();
    expect(engine.status.state).toBe('gecici');
    expect(engine.snapshot().cards.map((c) => c.id)).toEqual(['bilim-0001']);
    broken = false;
    await engine.sync();
    expect(engine.snapshot().cards).toHaveLength(3);
    broken = true;
    await engine.redownload();
    expect(engine.status.state).toBe('gecici');
    expect(engine.snapshot().cards).toHaveLength(3);
  });
});
