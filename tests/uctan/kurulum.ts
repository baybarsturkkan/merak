import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { TestProject } from 'vitest/node';
import { startLab } from '../../tools/lab/sunucu';
import { findChrome } from '../../tools/lab/tarayici';
import { deck, guide } from './deste';

declare module 'vitest' {
  export interface ProvidedContext {
    lab: { url: string; dir: string };
  }
}

/** Bütün uçtan uca testler için tek laboratuvar: üretim derlemesi + yerel GitHub taklidi */
export default async function setup({ provide }: TestProject) {
  if (!existsSync('dist/index.html')) throw new Error('Önce derle: npm run build');
  if (!findChrome()) throw new Error('Chrome bulunamadı; CHROME_PATH ile yolunu ver');
  const dir = mkdtempSync(path.join(tmpdir(), 'merak-uctan-'));
  const base = path.join(dir, 'sablonlar', 'deste');
  mkdirSync(path.join(base, 'kartlar'), { recursive: true });
  mkdirSync(path.join(base, 'rehber'));
  for (const [domain, cards] of Object.entries(deck())) {
    writeFileSync(path.join(base, 'kartlar', `${domain}.json`), JSON.stringify(cards, null, 2));
  }
  writeFileSync(path.join(base, 'rehber', 'tarih.json'), JSON.stringify(guide(), null, 2));
  const lab = await startLab({ dir, site: 'dist' });
  provide('lab', { url: lab.url, dir });
  return async () => {
    await lab.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
}
