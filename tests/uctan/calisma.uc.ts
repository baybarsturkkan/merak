import { describe, expect, it } from 'vitest';
import type { Page } from '../../tools/lab/tarayici';
import { device, events, makeRepo, realErrors, setting, settle, until } from './yardim';

/** Ekrandaki kartı cevaplar; not düğmesinin söylediği süreyi döner */
async function answer(page: Page, knows: boolean, grade = ''): Promise<string> {
  await page.waitFor('.choices .choice');
  await settle();
  const n = (await page.text('.question')).match(/^(\d+)\./)![1];
  if (await page.exists('.options button.option')) await page.click(knows ? `text=Yanıt ${n}` : 'text=Birinci çeldirici');
  else if (knows) await page.fill('.study-main textarea', `Yanıt ${n}`);
  await page.click('.choices .choice:nth-child(2)');
  await page.waitFor('.grades');
  await settle();
  const target = grade ? `text=${grade}` : knows ? '.grade-hits .grade:last-of-type' : '.grade.again';
  const when = await page.eval<string>(
    `[...document.querySelectorAll('.grade')].find((b) => ${grade ? `b.innerText.includes(${JSON.stringify(grade)})` : `b.matches(${JSON.stringify(knows ? '.grade-hits .grade' : '.again')})`}).querySelector('small').innerText`,
  );
  await page.click(target);
  return when;
}

const day = (n: number, hour = 9) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
};

describe('çalışma oturumu', () => {
  it('telefonda baştan sona: cevaplar kaydedilir, bilinemeyen yeniden gelir, özet açılır', async () => {
    await makeRepo('oturum');
    setting('oturum', 'newPerDay', 4);
    const { page } = await device('oturum', 'telefon');
    await page.waitFor('.hub');
    expect(await page.text('.hub')).toMatch(/4/);
    await page.goto('#/calis');
    await answer(page, false);
    for (let i = 0; i < 3; i++) await answer(page, true);
    // Bilinemeyen kart sonda yeniden gelir
    await answer(page, true);
    await page.waitFor('.summary');
    await until('kayıtlar GitHub’da', () => events('oturum').filter((e) => e.type === 'tekrar').length === 5);
    const mine = events('oturum').filter((e) => e.type === 'tekrar');
    expect(new Set(mine.map((e) => e.id)).size).toBe(5);
    expect(mine.map((e) => e.file).every((f) => f.endsWith('-telefon.jsonl'))).toBe(true);
    expect(mine.filter((e) => e.phase === 'ontest')).toHaveLength(4);
    expect(realErrors(page)).toEqual([]);
  });

  it('düğmede yazan süre, kartın gerçekten geri geldiği gündür', async () => {
    await makeRepo('sure');
    setting('sure', 'newPerDay', 1, day(0, 0)); // test günün hangi saatinde koşarsa koşsun sonraki ayar kazansın
    const first = await device('sure', 'bilgisayar', { keepProfile: 'sure', now: day(0) });
    await first.page.goto('#/calis');
    const when = await answer(first.page, true, 'Düşünerek');
    await first.page.waitFor('.summary');
    await until('kayıt', () => events('sure').some((e) => e.type === 'tekrar'));
    await first.browser.close();
    setting('sure', 'newPerDay', 0, day(0, 10));
    const days = when === 'yarın' ? 1 : Number(when.match(/^(\d+) gün/)![1]);

    const early = await device('sure', 'bilgisayar', { keepProfile: 'sure', now: day(days - 1, 22) });
    await early.page.goto('#/calis');
    await early.page.waitFor('text=Şu an düşen yıldız yok');
    expect(await early.page.text('.study-card')).toContain('yarın');
    await early.browser.close();

    const onTime = await device('sure', 'bilgisayar', { keepProfile: 'sure', now: day(days, 5) });
    await onTime.page.goto('#/calis');
    await onTime.page.waitFor('.question');
    expect(await onTime.page.text('.count')).toBe('1 kaldı');
  });

  it('geri alınan not sayılmaz, satır silinmez', async () => {
    await makeRepo('geri');
    setting('geri', 'newPerDay', 2);
    const { page } = await device('geri', 'bilgisayar');
    await page.goto('#/calis');
    await answer(page, true);
    await page.click('[aria-label="Geri al"]');
    // Cevabı az önce görülen kart baştan sorulmaz: not yeniden seçilir
    await page.waitFor('.grades');
    await settle();
    expect(await page.text('.count')).toBe('2 kaldı');
    await page.click('.grade.again');
    await answer(page, true);
    await page.goto('#/kartlar');
    await page.reload();
    await until('dört olay', () => events('geri').filter((e) => e.type.startsWith('tekrar')).length === 4);
    const log = events('geri').filter((e) => e.type.startsWith('tekrar')) as any[];
    const cancelled = log.find((e) => e.type === 'tekrar-iptal');
    expect(log.find((e) => e.id === cancelled.eventId)).toMatchObject({ rating: expect.any(Number) });
    const same = log.filter((e) => e.type === 'tekrar' && e.cardId === log.find((x) => x.id === cancelled.eventId).cardId);
    expect(same.map((e) => e.typed ?? '')).toEqual([same[0].typed ?? '', same[0].typed ?? '']);
  });
});
