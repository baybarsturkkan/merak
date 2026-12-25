import { describe, expect, it } from 'vitest';
import { device, makeRepo, realErrors } from './yardim';

const PAGES = ['bugun', 'atlas', 'oyun', 'okuma', 'rehber', 'istatistik', 'kartlar', 'ayarlar', 'dayanak', 'daha'];
/** Sayfa yana taşmasın */
const overflow = `document.documentElement.scrollWidth - innerWidth`;

describe('sayfalar', () => {
  it.each([
    ['telefon', 390, 844],
    ['telefon', 320, 640],
    ['bilgisayar', 1440, 900],
  ])('%s %i×%i: her bölüm hatasız açılır, yana taşmaz, iki görünümde de', async (name, w, h) => {
    const repo = `sayfa-${w}`;
    await makeRepo(repo);
    const { page } = await device(repo, name, { width: w, height: h, dpr: 1, webgl: true });
    for (const look of ['uzay', 'gunduz']) {
      await page.eval(`localStorage.setItem('merak-gorunum', '${look}')`);
      await page.reload();
      for (const p of PAGES) {
        await page.goto(`#/${p}`);
        await page.waitFor(p === 'daha' ? '.more a' : 'h1');
        expect(await page.eval(overflow), `${p} ${look}`).toBeLessThanOrEqual(0);
      }
    }
    expect(realErrors(page)).toEqual([]);
  });
});
