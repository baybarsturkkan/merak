import { describe, expect, it } from 'vitest';
import type { Page } from '../../tools/lab/tarayici';
import { deck } from './deste';
import { device, editCards, makeRepo, realErrors, setting, settle, studied } from './yardim';

/** Öğelerin ekrandaki kutuları: [üst, alt] */
const boxes = (page: Page, q: string) =>
  page.eval<[number, number][]>(
    `[...document.querySelectorAll(${JSON.stringify(q)})].map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; })`,
  );
const LONG = 'Bu açıklama bilerek uzun tutuldu: küçük ekranda düğmeleri aşağı iterse deneme bunu görsün. '.repeat(9);

/** Küçük ve basık ekranlar, klavyeyle gezinti */
describe('ekran', () => {
  it.each([
    ['telefon', 360, 740],
    ['telefon', 844, 390],
    ['bilgisayar', 1366, 640],
  ])('%s %i×%i: güven ve not düğmeleri, cevap ve açıklamanın başı kaydırmadan görünür', async (name, w, h) => {
    const repo = `sigma-${w}`;
    await makeRepo(repo);
    editCards(repo, (c) => ({ ...c, why: LONG }));
    studied(repo, Object.values(deck()).flat(), 20);
    setting(repo, 'newPerDay', 0);
    const { page } = await device(repo, name, { width: w, height: h, dpr: 1 });
    await page.goto('#/calis');
    // Görselli, görselsiz ve seçenekli kartlar
    for (let i = 0; i < 6; i++) {
      await page.waitFor('.choices .choice');
      await settle();
      for (const [top, bottom] of await boxes(page, '.choices .choice')) {
        expect(top, `kart ${i}`).toBeGreaterThanOrEqual(0);
        expect(bottom, `kart ${i}`).toBeLessThanOrEqual(h);
      }
      if (await page.exists('.options button.option')) await page.click('.options button.option');
      await page.click('.choices .choice');
      await page.waitFor('.grades');
      await settle();
      const grades = await boxes(page, '.grade');
      for (const [, bottom] of grades) expect(bottom, `kart ${i}`).toBeLessThanOrEqual(h);
      const [[top]] = await boxes(page, '.answer, .options');
      const [[why]] = await boxes(page, '.why-text');
      expect(top, `kart ${i}, cevap`).toBeGreaterThanOrEqual(0);
      expect(why + 24, `kart ${i}, açıklama`).toBeLessThanOrEqual((await boxes(page, '.grade-bar'))[0][0]);
      await page.click('.grade');
    }
    expect(realErrors(page)).toEqual([]);
  });

  it('yan çevrilmiş telefonda yakın plan: süre işlerken dört seçenek, seçince “Sonraki” menünün üstünde', async () => {
    await makeRepo('yakin');
    editCards('yakin', (c, all) => ({ ...c, image: { ...all[2].image!, src: all[2].image!.src.replace('.svg', `-${c.id}.svg`) } }));
    const { page } = await device('yakin', 'telefon', { width: 844, height: 390, dpr: 1 });
    await page.insets({ left: 47, right: 47, bottom: 21 });
    await page.goto('#/oyun');
    await page.click('.game-card.yakin-plan');
    await page.waitFor('.closeup .option');
    const [[menu]] = await boxes(page, '.nav');
    const options = await boxes(page, '.closeup .option');
    expect(options).toHaveLength(4);
    for (const [top, bottom] of options) {
      expect(top).toBeGreaterThan(0);
      expect(bottom).toBeLessThanOrEqual(menu);
    }
    await page.click('.closeup .option');
    await page.waitFor('text=Sonraki görsel');
    await settle();
    // Sonuç ile “Sonraki” aynı ekranda
    const [[, next]] = await boxes(page, '.closeup .btn-primary');
    expect(next).toBeLessThanOrEqual(menu);
    expect((await boxes(page, '.closeup .option[data-result="dogru"]'))[0][0]).toBeGreaterThanOrEqual(0);
    // Oyunun ortasında menüden “Oyun”a basan listeye döner
    await page.click('.nav a[href="#/oyun"]');
    await page.waitFor('.game-card.zaman');
    expect(realErrors(page)).toEqual([]);
  });

  it('çentikli telefon yan çevrilince hiçbir yazı ve düğme çentiğin altında kalmaz', async () => {
    await makeRepo('centik');
    const { page } = await device('centik', 'telefon', { width: 844, height: 390, dpr: 1 });
    await page.insets({ left: 47, right: 47, bottom: 21 });
    for (const p of ['bugun', 'atlas', 'oyun', 'kartlar', 'ayarlar', 'calis']) {
      await page.goto(`#/${p}`);
      await page.waitFor('h1');
      const under = await page.eval<string[]>(
        `[...document.querySelectorAll('h1, h2, p, a, button, input')]
          .filter((e) => e.getClientRects().length && !e.closest('.sr-only, .skip, .areas, .fading'))
          .filter((e) => { const r = e.getBoundingClientRect(); return r.left < 46 || r.right > innerWidth - 46; })
          .map((e) => e.outerHTML.slice(0, 80))`,
      );
      expect(under, p).toEqual([]);
    }
  });

  it('Atlas’ın yıl kaydırıcısı ok tuşunun her basışında yılı değiştirir', async () => {
    await makeRepo('yil');
    const { page } = await device('yil', 'bilgisayar');
    await page.goto('#/atlas');
    await page.waitFor('.timeline input');
    await page.eval(`document.querySelector('.timeline input').focus()`);
    const year = () => page.eval<string>(`document.querySelector('.timeline input').getAttribute('aria-valuetext')`);
    let before = await year();
    for (const key of [...Array(14).fill('ArrowLeft'), ...Array(6).fill('ArrowRight')]) {
      await page.press(key);
      const now = await year();
      expect(now, `${before}, ${key}`).not.toBe(before);
      before = now;
    }
  });

  it('ana sayfadaki sönen görsellerin adı cevabı söylemez', async () => {
    await makeRepo('ipucu');
    studied('ipucu', Object.values(deck()).flat(), 20);
    const { page } = await device('ipucu', 'telefon');
    await page.waitFor('.fading button');
    const labels = await page.eval<string[]>(`[...document.querySelectorAll('.fading button')].map((b) => b.getAttribute('aria-label'))`);
    expect(labels.length).toBeGreaterThan(3);
    for (const l of labels) {
      expect(l).toMatch(/\d+\. deneme sorusunun cevabı nedir\?.*Hatırlama olasılığı %\d+/);
      expect(l).not.toMatch(/Yanıt|Deneme olayı|Yer \d/);
    }
  });

  it('basılan düğme kalkınca klavye odağı sayfanın başına düşmez', async () => {
    await makeRepo('odak-kal');
    setting('odak-kal', 'newPerDay', 0);
    const { page } = await device('odak-kal', 'bilgisayar');
    const focused = () => page.eval<string>(`document.activeElement.tagName + ' ' + document.activeElement.textContent.trim().slice(0, 40)`);
    const press = async (label: string) => {
      await page.eval(`[...document.querySelectorAll('button, a')].find((b) => b.textContent.trim() === ${JSON.stringify(label)}).focus()`);
      await page.press('Enter');
    };
    await page.goto('#/ayarlar');
    await page.waitFor('text=Karekod göster');
    await press('Karekod göster');
    await page.waitFor('.pair svg');
    expect(await focused()).not.toMatch(/^BODY/);
    await press('Vazgeç');
    await page.waitFor('text=Karekod göster');
    expect(await focused()).toBe('BUTTON Karekod göster');
    // Çalışma ekranına geçince bölüm menüsü de gider: odak yeni ekranın başlığına
    await page.eval(`document.querySelector('.nav a').focus()`);
    await page.eval(`location.hash = '#/calis'`);
    await page.waitFor('text=Şu an düşen yıldız yok');
    expect(await focused()).toBe('H1 Şu an düşen yıldız yok');
    expect(realErrors(page)).toEqual([]);
  });
});
