import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { answerNew, device, fault, makeRepo, realErrors, repoDir, reviews, settle, unique, until } from './yardim';

describe('eşitleme', () => {
  it('çevrimdışı verilen cevaplar, uygulama çevrimdışı kapatılıp açılsa da kaybolmaz', async () => {
    await makeRepo('cevrimdisi');
    const { browser, page } = await device('cevrimdisi', 'telefon');
    await page.eval(`await navigator.serviceWorker.ready; 1`);
    await page.reload();
    await browser.offline(true);
    await page.goto('#/calis');
    await answerNew(page);
    await answerNew(page);
    await page.goto('about:blank');
    await page.goto('#/bugun');
    await page.waitFor('.hub');
    expect(reviews('cevrimdisi')).toHaveLength(0);
    await browser.offline(false);
    await page.reload();
    await until('iki cevap', () => reviews('cevrimdisi').length === 2);
    expect(unique('cevrimdisi')).toBe(true);
  });

  it('cevap birkaç saniyede gider; gidemeden kapanan sekmenin cevabı sonraki açılışta gider', async () => {
    await makeRepo('kapanan-sekme');
    const { browser, page } = await device('kapanan-sekme', 'bilgisayar');
    await page.goto('#/calis');
    await answerNew(page);
    await until('ilk cevap', () => reviews('kapanan-sekme').length === 1, 5000);
    await answerNew(page);
    await settle();
    await page.close();
    const again = await browser.newPage();
    await again.goto('');
    await until('ikinci cevap', () => reviews('kapanan-sekme').length === 2);
    expect(unique('kapanan-sekme')).toBe(true);
    expect(realErrors(again)).toEqual([]);
  });

  it('yazıldığı hâlde yanıtı kaybolan kayıt ikinci kez yazılmaz', async () => {
    await makeRepo('kayip-yanit');
    const { page } = await device('kayip-yanit', 'bilgisayar');
    await fault('kayip-yanit', [{ method: 'PUT', drop: true, after: true, times: 1 }]);
    await page.goto('#/calis');
    for (let i = 0; i < 5; i++) await answerNew(page);
    await page.waitFor('.sync, .session');
    await page.goto('#/bugun');
    await page.reload();
    await until('beş cevap', () => reviews('kayip-yanit').length >= 5);
    await new Promise((r) => setTimeout(r, 800));
    expect(reviews('kayip-yanit')).toHaveLength(5);
    expect(unique('kayip-yanit')).toBe(true);
  });

  it('bozuk satır ve bilinmeyen olay türü uygulamayı durdurmaz', async () => {
    await makeRepo('bozuk');
    writeFileSync(path.join(repoDir('bozuk'), 'kartlar', 'bilim.json'), '[{ bozuk json');
    const dir = path.join(repoDir('bozuk'), 'kayit');
    const { page } = await device('bozuk', 'bilgisayar', { connected: false });
    const { mkdirSync } = await import('node:fs');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, '2026-10-laptop.jsonl'), 'bu bir json değil\n{"id":"gelecek01","ts":"2026-10-02T10:00:00.000Z","device":"laptop","type":"yeni-tur","x":1}\n');
    const { connect } = await import('../../tools/lab/tarayici');
    await connect(page, 'deneme/bozuk', 'bilgisayar');
    await page.waitFor('.hub');
    expect(await page.text()).toMatch(/veri satırı okunamadı/);
    expect(realErrors(page)).toEqual([]);
  });
});
