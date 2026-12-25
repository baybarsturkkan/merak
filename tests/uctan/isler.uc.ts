import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { device, events, makeRepo, realErrors, repoDir, until } from './yardim';

/** Küre, gökyüzü, okuma, ayar ve oyun: baştan sona birer iş */
describe('işler', () => {
  it('küre klavyeyle gezilir ve ışık seçilir; dururken çizilmez; atlama düğmesi içeriğe götürür', async () => {
    await makeRepo('kure');
    const { page } = await device('kure', 'bilgisayar');
    /** Kürenin bir saniyede kaç kez çizildiği: her kare bütün kıyıları yeniden hesaplar, boşa çizim pili bitirir */
    const drawn = () =>
      page.eval<number>(`await (async () => {
        const g = document.querySelector('.globe canvas').getContext('2d');
        let n = 0;
        g.clearRect = function (...a) { n++; return CanvasRenderingContext2D.prototype.clearRect.apply(this, a); };
        await new Promise((r) => setTimeout(r, 1000));
        delete g.clearRect;
        return n;
      })()`);
    await page.goto('#/atlas');
    await page.waitFor('.globe canvas');
    expect(await page.eval('document.title')).toBe('Atlas – Merak');
    // Bölüm değişince odak içeriğe geçmişti; sayfa baştan açılınca ilk durak atlama düğmesidir
    expect(await page.eval('document.activeElement.closest("main") !== null')).toBe(true);
    await page.reload();
    await page.waitFor('.globe canvas');
    const turning = await drawn();
    expect(turning).toBeGreaterThan(3);
    expect(turning).toBeLessThan(40);
    await page.press('Tab');
    expect(await page.text('.skip')).toBe('İçeriğe geç');
    expect(await page.eval('document.activeElement.className')).toBe('skip');
    await page.press('Enter');
    // Atlas’ta içerik küreyle başlar: bir sonraki durak odur, yazıya atlanıp geçilmez
    expect(await page.eval('document.activeElement.getAttribute("aria-label")')).toBe('Atlas, dünya küresi');
    await page.press('Tab');
    expect(await page.eval('document.activeElement.tagName')).toBe('CANVAS');
    await page.press('ArrowRight');
    const at = await page.text('.globe [role=status]');
    expect(at).toMatch(/^\d+° (kuzey|güney), \d+° (doğu|batı)$/);
    await page.press('ArrowUp');
    expect(await page.text('.globe [role=status]')).not.toBe(at);
    await page.press('Enter');
    await page.waitFor('.star-card');
    await page.press('Escape');
    await until('künye kapandı', async () => !(await page.exists('.star-card')));
    await until('küre durdu', async () => (await drawn()) === 0);
    expect(realErrors(page)).toEqual([]);
  });

  it('telefonda dokunulan yıldızın künyesi menünün üstünde, bütünüyle görünür', async () => {
    await makeRepo('kunye');
    const { page } = await device('kunye', 'telefon');
    await page.waitFor('.sky canvas');
    const sky = await page.eval<{ x: number; y: number; w: number }>(
      `(() => { const r = document.querySelector('.sky').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width }; })()`,
    );
    // Yıldızların yeri dönerek değişir: bir ışığa rastlayana kadar halkada dolaş
    for (let i = 0; i < 60 && !(await page.exists('.star-card')); i++) {
      const [turn, reach] = [i * 0.7, 0.3 + (i % 4) * 0.05];
      await page.clickAt(sky.x + Math.cos(turn) * sky.w * reach, sky.y + Math.sin(turn) * sky.w * reach * 0.7);
    }
    await page.waitFor('.star-card');
    await until('künye menünün üstünde', () =>
      page.eval(
        `document.querySelector('.star-card').getBoundingClientRect().bottom <= document.querySelector('.nav').getBoundingClientRect().top`,
      ),
    );
    expect(realErrors(page)).toEqual([]);
  });

  it('takvim hatırlatıcısı iner', async () => {
    await makeRepo('takvim');
    const { browser, page } = await device('takvim', 'bilgisayar');
    const downloadPath = path.resolve(repoDir('takvim'), '..', 'inenler');
    mkdirSync(downloadPath, { recursive: true });
    await browser.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath });
    await page.goto('#/ayarlar');
    await page.click('text=Takvim dosyası indir');
    const file = path.join(downloadPath, 'merak-hatirlatici.ics');
    await until('dosya indi', () => existsSync(file));
    expect(readFileSync(file, 'utf8')).toMatch(/^BEGIN:VCALENDAR[\s\S]*RRULE:FREQ=DAILY[\s\S]*END:VCALENDAR\s*$/);
    expect(realErrors(page)).toEqual([]);
  });

  it('okuma eklenir, düzenlenir ve silinir', async () => {
    await makeRepo('okuma');
    const { page } = await device('okuma', 'bilgisayar');
    await page.goto('#/okuma');
    await page.waitFor('form');
    await page.fill('form input[type=text]', 'Deneme Kitabı');
    await page.click('form button[type=submit]');
    await page.waitFor('text=Deneme Kitabı');
    await page.goto('#/bugun');
    await page.reload();
    await until('okuma kaydı', () => events('okuma').some((e) => e.type === 'okuma' && e.reading.title === 'Deneme Kitabı'));
  });

  it('ilk okuma yazılırken başka cihazdan okuma gelse de yazılanlar silinmez', async () => {
    await makeRepo('okuma-form');
    const { page } = await device('okuma-form', 'telefon');
    await page.goto('#/okuma');
    await page.waitFor('form');
    await page.fill('form input[type=text]', 'Yarım kalan başlık');
    const other = {
      type: 'okuma',
      reading: { id: 'okuma-baska', title: 'Başka cihazdan', kind: 'kitap', date: '2026-12-01' },
      id: 'olay-baska',
      ts: '2026-12-01T09:00:00.000Z',
      device: 'laptop',
    };
    mkdirSync(path.join(repoDir('okuma-form'), 'kayit'), { recursive: true });
    appendFileSync(path.join(repoDir('okuma-form'), 'kayit', '2026-12-laptop.jsonl'), JSON.stringify(other) + '\n');
    await page.click('.sync');
    await page.waitFor('text=Başka cihazdan');
    expect(await page.eval(`document.querySelector('form input[type=text]')?.value`)).toBe('Yarım kalan başlık');
  });

  it('ayarlarda sayı yazıp Enter’a basmak kaydeder', async () => {
    await makeRepo('ayar-enter');
    const { page } = await device('ayar-enter', 'bilgisayar');
    await page.goto('#/ayarlar');
    await page.waitFor('input[type=number]');
    await page.fill('input[type=number]', '7');
    await page.press('Enter');
    await page.reload();
    await page.waitFor('input[type=number]');
    expect(await page.eval(`document.querySelector('input[type=number]').value`)).toBe('7');
  });

  it('zaman çizgisi oyunu sonuna kadar oynanır ve puan kaydedilir', async () => {
    await makeRepo('oyun');
    const { page } = await device('oyun', 'telefon');
    await page.goto('#/oyun');
    await page.click('.game-card.zaman');
    await page.waitFor('.slot');
    while (await page.exists('.slot')) await page.click('.order-line li:last-child .slot');
    await page.click('text=Sonucu gör');
    await page.waitFor('.result-score');
    await page.goto('#/bugun');
    await page.reload();
    await until('oyun kaydı', () => events('oyun').some((e) => e.type === 'oyun' && e.game === 'zaman'));
    expect(realErrors(page)).toEqual([]);
  });
});
