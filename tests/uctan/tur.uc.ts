import { describe, expect, it } from 'vitest';
import type { Page } from '../../tools/lab/tarayici';
import { deck } from './deste';
import { device, events, makeRepo, realErrors, setting, settle, studied, until } from './yardim';

/** Ekrandaki kartı bilir */
async function know(page: Page): Promise<void> {
  await page.waitFor('.choices .choice');
  await settle();
  const n = (await page.text('.question')).match(/^(\d+)\./)![1];
  if (await page.exists('.options button.option')) await page.click(`text=Yanıt ${n}`);
  await page.click('.choices .choice');
  await page.waitFor('.grades');
  await settle();
  await page.click('.grade-hits .grade');
}

/** Tur ekranının elle ve klavyeyle kullanımı */
describe('tur ekranı', () => {
  it('çift dokunuş, cevap okunmadan not verdirmez', async () => {
    await makeRepo('cift');
    setting('cift', 'newPerDay', 3);
    const { page } = await device('cift', 'telefon');
    await page.goto('#/calis');
    await page.waitFor('.choices .choice');
    await settle();
    if (await page.exists('.options button.option')) await page.click('.options button.option');
    const [x, y] = await page.eval<[number, number]>(
      `(() => { const r = document.querySelector('.choices .choice:nth-child(3)').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`,
    );
    await page.clickAt(x, y);
    await page.clickAt(x, y);
    await page.waitFor('.grades');
    await settle();
    expect(await page.text('.count')).toBe('3 kaldı');
    // İki kez basılan not düğmesi de sonraki karta dokunmaz
    const again = await page.eval<[number, number]>(
      `(() => { const r = document.querySelector('.grade.again').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`,
    );
    await page.clickAt(...again);
    await page.clickAt(...again);
    await settle();
    expect(await page.exists('.grades')).toBe(false);
    expect(await page.text('.count')).toBe('3 kaldı');
  });

  it('uzun aradan dönene kısa tur önerilir, uzun tur bir dokunuş uzaktadır', async () => {
    await makeRepo('donus');
    studied('donus', Object.values(deck()).flat().slice(0, 24), 50);
    const { page } = await device('donus', 'bilgisayar');
    await page.goto('#/bugun');
    await page.waitFor('text=50 gün ara verdin');
    expect(await page.text('.hub')).toContain('10');
    await page.click('text=Uzun tur');
    await page.waitFor('.question');
    expect(Number((await page.text('.count')).split(' ')[0])).toBeGreaterThanOrEqual(24);
    await page.goto('#/calis/kisa');
    await page.reload();
    await page.waitFor('.question');
    expect(await page.text('.count')).toBe('10 kaldı');
    // Birkaç cevaptan sonra da aynı gün kısa tur önerilir: düğme turun ortasında uzuna atlamaz
    for (let i = 0; i < 2; i++) await know(page);
    await page.goto('#/bugun');
    await page.reload();
    await page.waitFor('text=50 günlük aradan sonra bugün 2 kart gördün');
    expect(await page.text('.hub')).toContain('10');
  });

  it('bilgisayarda yazmaya hemen başlanır: cevabın ilk rakamı güven sayılmaz', async () => {
    await makeRepo('rakam');
    studied('rakam', Object.values(deck()).flat().filter((c) => c.type === 'soru').slice(0, 3), 20);
    setting('rakam', 'newPerDay', 0);
    const { page } = await device('rakam', 'bilgisayar');
    await page.goto('#/calis');
    await page.waitFor('.choices .choice');
    await settle();
    for (const k of '1839') await page.press(k);
    expect(await page.exists('.grades')).toBe(false);
    expect(await page.eval(`document.querySelector('.study-main textarea').value`)).toBe('1839');
    await page.press('Enter');
    await page.press('3');
    await page.waitFor('.grades');
    expect(await page.text('.study-main')).toContain('1839');
  });

  it('odak kaybolmaz: cevap açılınca cevaba, not verilince soruya, bitince özete geçer', async () => {
    await makeRepo('odak');
    setting('odak', 'newPerDay', 2);
    const { page } = await device('odak', 'telefon');
    await page.goto('#/calis');
    const focused = () => page.eval<string>(`document.activeElement.className || document.activeElement.tagName`);
    for (let i = 0; i < 2; i++) {
      await page.waitFor('.choices .choice');
      await settle();
      if (i) expect(await focused()).toBe('question');
      if (await page.exists('.options button.option')) await page.click('.options button.option');
      await page.click('.choices .choice');
      await page.waitFor('.grades');
      expect(await focused()).toMatch(/^(answer|options)$/);
      // Telefonda sekme sırası görünen sırayla aynı: yukarıdan aşağı, soldan sağa
      const order = await page.eval<number[][]>(
        `[...document.querySelectorAll('.grade')].map((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.y), Math.round(r.x)]; })`,
      );
      expect(order).toEqual([...order].sort((a, b) => a[0] - b[0] || a[1] - b[1]));
      await settle();
      // Seçenekli kartta yanlış seçildiyse tek düğme “Anladım”dır; kart turda döneceği yer kalmadığı için bitmiştir
      await page.click(await page.exists('.grade-hits .grade') ? '.grade-hits .grade' : '.grade');
    }
    await page.waitFor('.summary');
    expect(await focused()).toBe('H1');
    expect(realErrors(page)).toEqual([]);
  });

  it('klavyeyle: yazı alanı kısayolları yutmaz, not tuşla verilir', async () => {
    await makeRepo('klavye');
    setting('klavye', 'newPerDay', 3);
    const { page } = await device('klavye', 'bilgisayar');
    await page.goto('#/calis');
    for (let i = 0; i < 3; i++) {
      await page.waitFor('.choices .choice');
      await settle();
      if (await page.exists('.options button.option')) await page.click('.options button.option');
      else {
        await page.click('.study-main textarea');
        await page.type('1 numaralı tahmin');
        await page.press('Enter');
      }
      await page.press('2');
      await page.waitFor('.grades');
      await settle();
      await page.press('3');
    }
    await until('kayıtlar', () => events('klavye').filter((e) => e.type === 'tekrar').length >= 3);
  });
});
