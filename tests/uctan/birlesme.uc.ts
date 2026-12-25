import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { answerNew, device, events, makeRepo, repoDir, reviews, unique, until } from './yardim';

describe('cihazlar arası birleşme', () => {
  it('iki cihazın cevapları birleşir, var olan satırlar değişmez', async () => {
    await makeRepo('iki-cihaz');
    const phone = await device('iki-cihaz', 'telefon');
    await phone.page.goto('#/calis');
    await answerNew(phone.page);
    await phone.page.goto('#/bugun');
    await phone.page.reload();
    await until('telefonun cevabı', () => reviews('iki-cihaz').length === 1);
    const file = path.join(repoDir('iki-cihaz'), 'kayit', reviews('iki-cihaz')[0].file);
    const before = readFileSync(file, 'utf8');

    const pc = await device('iki-cihaz', 'bilgisayar');
    await pc.page.waitFor('.home-facts');
    expect(await pc.page.text('.home-facts')).toContain('1 tanesi doğdu');
    await pc.page.goto('#/calis');
    await answerNew(pc.page);
    await pc.page.goto('#/bugun');
    await pc.page.reload();
    await until('iki cevap', () => reviews('iki-cihaz').length === 2);
    expect(new Set(reviews('iki-cihaz').map((e) => e.file)).size).toBe(2);
    expect(readFileSync(file, 'utf8')).toBe(before);
  });

  it('depodaki kayıt dosyası geri alınırsa cevaplar kendiliğinden yeniden gönderilir', async () => {
    await makeRepo('geri-alinan');
    const { page } = await device('geri-alinan', 'telefon');
    await page.goto('#/calis');
    for (let i = 0; i < 5; i++) await answerNew(page);
    await until('beş cevap', () => reviews('geri-alinan').length === 5);
    const file = path.join(repoDir('geri-alinan'), 'kayit', events('geri-alinan')[0].file);
    writeFileSync(file, readFileSync(file, 'utf8').split('\n').slice(0, 2).join('\n') + '\n');
    await page.goto('#/bugun');
    await page.click('.sync');
    await until('beş cevap yeniden', () => reviews('geri-alinan').length === 5);
    expect(unique('geri-alinan')).toBe(true);
  });
});
