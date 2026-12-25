import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, inject } from 'vitest';
import type { AppEvent, Card } from '../../src/lib/schema';
import type { Fault } from '../../tools/lab/sunucu';
import { Browser, connect, type OpenOptions, type Page } from '../../tools/lab/tarayici';

const lab = inject('lab');
const opened: Browser[] = [];

afterEach(async () => {
  await Promise.all(opened.splice(0).map((b) => b.close()));
});

async function control(what: string, body: unknown): Promise<void> {
  const r = await fetch(new URL(`/lab/${what}`, lab.url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`laboratuvar: ${await r.text()}`);
}

/** Testin kendi deposunu kurar */
export const makeRepo = (name: string, template = 'deste') => control('depo', { depo: `deneme/${name}`, sablon: template });
export const fault = (name: string, arizalar: Fault[]) => control('ariza', { depo: `deneme/${name}`, arizalar });
export const repoDir = (name: string) => path.join(lab.dir, 'depolar', `deneme__${name}`);

/** “GitHub’a” yazılmış olaylar */
export function events(name: string): Array<AppEvent & { file: string }> {
  const dir = path.join(repoDir(name), 'kayit');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((file) =>
    readFileSync(path.join(dir, file), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => ({ ...(JSON.parse(l) as AppEvent), file })),
  );
}

export const reviews = (name: string) => events(name).filter((e) => e.type === 'tekrar');
/** Hiçbir olay iki kez yazılmamış mı? */
export const unique = (name: string) => new Set(events(name).map((e) => e.id)).size === events(name).length;

/** Başka bir cihazdan gelmiş gibi ayar yazar */
export function setting(repo: string, key: string, value: number, ts = new Date().toISOString()): void {
  const dir = path.join(repoDir(repo), 'kayit');
  mkdirSync(dir, { recursive: true });
  appendFileSync(
    path.join(dir, `${ts.slice(0, 7)}-laptop.jsonl`),
    `${JSON.stringify({ id: `ayar${Math.random().toString(36).slice(2, 10)}`, ts, device: 'laptop', type: 'ayar', key, value })}\n`,
  );
}

/** Kartlar `days` gün önce ilk kez görülmüş ve bilinmiş gibi geçmiş yazar */
export function studied(repo: string, cards: readonly Card[], days: number): void {
  const dir = path.join(repoDir(repo), 'kayit');
  mkdirSync(dir, { recursive: true });
  const at = Date.now() - days * 86400_000;
  const ts = (i: number) => new Date(at + i * 1000).toISOString();
  appendFileSync(
    path.join(dir, `${ts(0).slice(0, 7)}-eski.jsonl`),
    cards
      .map((c, i) => `${JSON.stringify({ id: `eski${String(i).padStart(6, '0')}`, ts: ts(i), device: 'eski', type: 'tekrar', cardId: c.id, rating: 3, phase: 'ontest', ms: 9000 })}\n`)
      .join(''),
  );
}

/** Deponun kartlarını yerinde değiştirir (cihaz bağlanmadan önce) */
export function editCards(repo: string, edit: (c: Card, all: Card[]) => Card): void {
  const dir = path.join(repoDir(repo), 'kartlar');
  for (const f of readdirSync(dir)) {
    const cards = JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as Card[];
    writeFileSync(path.join(dir, f), JSON.stringify(cards.map((c) => edit(c, cards)), null, 2));
  }
}

export interface Session {
  browser: Browser;
  page: Page;
}

/** Yeni bir cihaz: kendi profili, istenirse bağlanmış hâlde */
export async function device(
  repo: string,
  name: string,
  o: Partial<OpenOptions> & { connected?: boolean; keepProfile?: string; webgl?: boolean } = {},
): Promise<Session> {
  const { connected = true, keepProfile, webgl = false, args = [], ...rest } = o;
  const browser = await Browser.open({
    url: lab.url,
    profile: path.join(lab.dir, 'profiller', keepProfile ?? `${repo}-${name}-${Math.random().toString(36).slice(2, 8)}`),
    shots: path.join(lab.dir, 'resim'),
    timeout: 55_000,
    fakeImages: true,
    // Ekran kartı olmayan Chrome karadeliği işlemciyle çizer ve öbür testleri yavaşlatır; onu sayfalar.uc.ts dener
    args: webgl ? args : ['--disable-3d-apis', ...args],
    ...(name === 'telefon' ? { width: 390, height: 844, dpr: 2, mobile: true } : {}),
    ...rest,
  });
  opened.push(browser);
  const page = await browser.newPage();
  if (connected) await connect(page, `deneme/${repo}`, name);
  return { browser, page };
}

/** Ekrandaki yeni kartı “bilmiyorum” diye cevaplar */
export async function answerNew(page: Page): Promise<void> {
  await page.waitFor('.choices .choice');
  await settle();
  if (await page.exists('.options button.option')) await page.click('.options button.option');
  await page.click('.choices .choice');
  await page.waitFor('.grade.again');
  await settle();
  await page.click('.grade.again');
}

/** Koşul sağlanana kadar bekler */
export async function until(what: string, ok: () => boolean | Promise<boolean>, ms = 8000): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await ok()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`beklenen olmadı: ${what}`);
}

/** Konsol hataları; laboratuvarın bilerek çıkardıkları dışında */
export const realErrors = (page: Page) => page.errors.filter((e) => !/apple-mobile-web-app|Failed to load resource/.test(e));

/** Yeni açılan düğmeler çift dokunuşa karşı kısa süre kapalıdır (Calisma.tsx, SETTLE_MS) */
export const settle = () => new Promise<void>((r) => setTimeout(r, 450));
