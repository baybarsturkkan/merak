import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanRepo, isRepo, newTokenUrl } from '../src/lib/repo';
import { CardSchema, parseGuide } from '../src/lib/schema';
import { startLab, type Lab } from '../tools/lab/sunucu';
import { veriPlugin } from '../tools/veri-plugin';
import { card } from './helpers';

const root = mkdtempSync(path.join(tmpdir(), 'merak-guvenlik-'));
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

describe('deneme sunucusu', () => {
  let lab: Lab;
  const dir = path.join(root, 'lab');
  const victim = path.join(root, 'kurban');
  beforeAll(async () => {
    mkdirSync(path.join(dir, 'sablonlar', 'yeni'), { recursive: true });
    mkdirSync(victim);
    writeFileSync(path.join(victim, 'onemli.txt'), 'silinmemeli');
    lab = await startLab({ dir, site: root });
  });
  afterAll(() => lab.close());
  const post = (body: unknown, type = 'application/json') =>
    fetch(new URL('/lab/depo', lab.url), { method: 'POST', headers: { 'Content-Type': type }, body: JSON.stringify(body) });

  it('depo ya da şablon adıyla klasörünün dışına çıkılamaz', async () => {
    for (const depo of ['x/y/../../../kurban', '../../kurban', 'x/..', '..\\..\\kurban/x']) {
      expect((await post({ depo })).status, depo).toBeGreaterThanOrEqual(400);
    }
    expect((await post({ depo: 'ben/veri', sablon: '../../kurban' })).status).toBeGreaterThanOrEqual(400);
    expect(existsSync(path.join(victim, 'onemli.txt'))).toBe(true);
    const read = await fetch(new URL('/repos/ben%2F..%2F..%2F..%2Fkurban/x/contents/onemli.txt', lab.url), {
      headers: { Authorization: 'Bearer deneme-token' },
    });
    expect(read.status).toBe(404);
  });

  it('gizli bir formun gönderebileceği istek komut sayılmaz', async () => {
    expect((await post({ depo: 'ben/veri' }, 'text/plain')).status).toBe(415);
    expect((await post({ depo: 'ben/veri' })).status).toBe(200);
  });
});

describe('geliştirme sunucusunun veri kapısı', () => {
  let server: Server;
  let url = '';
  beforeAll(async () => {
    const dir = path.join(root, 'veri');
    mkdirSync(path.join(dir, 'kayit'), { recursive: true });
    let handler: (req: unknown, res: unknown, next: () => void) => void = () => {};
    (veriPlugin(dir) as any).configureServer({ middlewares: { use: (fn: typeof handler) => (handler = fn) } });
    server = createServer((req, res) => handler(req, res, () => res.writeHead(404).end()));
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });
  afterAll(() => server.close());
  const append = (headers: Record<string, string>) =>
    fetch(`${url}/__veri/append`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ path: 'kayit/2026-12-deneme.jsonl', events: [{ id: 'aaaaaaaa', type: 'ayar' }] }),
    });

  it('kayda yalnızca uygulamanın kendi sayfası satır ekler', async () => {
    const file = path.join(root, 'veri', 'kayit', '2026-12-deneme.jsonl');
    expect((await append({ 'Content-Type': 'text/plain' })).status).toBe(415);
    expect((await append({ 'Content-Type': 'application/json', Origin: 'https://kotu.example' })).status).toBe(403);
    expect(existsSync(file)).toBe(false);
    expect((await append({ 'Content-Type': 'application/json', Origin: url })).status).toBe(200);
    expect(readFileSync(file, 'utf8')).toContain('aaaaaaaa');
  });
});

describe('bağlantılar', () => {
  const image = {
    src: 'https://upload.wikimedia.org/a/b.jpg',
    page: 'https://commons.wikimedia.org/wiki/File:B.jpg',
    alt: 'Bir deneme görseli',
    credit: 'Deneme',
  };

  it('kart ve rehber yalnızca web adresine bağlanır', () => {
    expect(CardSchema.safeParse({ ...card('sanat-0001'), image }).success).toBe(true);
    for (const page of ['javascript:alert(1)', 'ms-settings:privacy', 'file:///C:/x', 'data:text/html,x']) {
      expect(CardSchema.safeParse({ ...card('sanat-0001'), image: { ...image, page } }).success, page).toBe(false);
      const guide = {
        area: 'tarih',
        updatedAt: '2026-10-26',
        intro: 'Bu alana nasıl girileceğini anlatan kısa bir giriş.',
        path: [{ title: 'Başla', text: 'İlk adım', items: [] }],
        items: [{ id: 'tarih-k01', title: 'Kaynak', kind: 'kitap', level: 'orta', lang: 'tr', why: 'Bu kaynak test için yazılmış.', url: page }],
      };
      expect(parseGuide(JSON.stringify(guide)).guide, page).toBeUndefined();
    }
  });

  it('depo adı adres olarak da yapıştırılabilir', () => {
    for (const typed of ['ben/veri', ' ben/veri ', 'https://github.com/ben/veri', 'github.com/ben/veri/', 'https://github.com/ben/veri.git']) {
      expect(cleanRepo(typed)).toBe('ben/veri');
    }
    expect(isRepo('ben/veri')).toBe(true);
    for (const bad of ['veri', 'ben/veri/dal', 'ben/../veri', '', '/veri']) expect(isRepo(bad), bad).toBe(false);
  });

  it('token formu en dar izinle ve süreyle açılır', () => {
    const url = new URL(newTokenUrl(new Date(2026, 11, 25)));
    expect(url.origin + url.pathname).toBe('https://github.com/settings/personal-access-tokens/new');
    expect(Object.fromEntries(url.searchParams)).toEqual({ name: 'Merak 2026-12-25', expires_in: '366', contents: 'write' });
  });
});

it('kaynakta eski Safari’nin açamadığı “(?<” geriye bakışı yok', () => {
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => (statSync(path.join(dir, f)).isDirectory() ? files(path.join(dir, f)) : [path.join(dir, f)]));
  const bad = files('src').filter((f) => /\(\?<[=!]/.test(readFileSync(f, 'utf8')));
  expect(bad).toEqual([]);
});
