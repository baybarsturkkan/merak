import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { answerNew, device, makeRepo, realErrors, repoDir, reviews, until } from './yardim';

/** Ekrandaki karekodu kamera görüntüsüne çevirir: Chrome’un sahte kamerası bu dosyayı oynatır */
function cameraFilm(squares: string, size: number): Buffer {
  const [w, h] = [640, 480];
  const px = Math.floor(420 / size);
  const [left, top] = [(w - px * size) >> 1, (h - px * size) >> 1];
  const light = Buffer.alloc(w * h, 235);
  for (const [, x, y] of squares.matchAll(/M(\d+) (\d+)h/g)) {
    for (let line = 0; line < px; line++) {
      const start = (top + Number(y) * px + line) * w + left + Number(x) * px;
      light.fill(16, start, start + px);
    }
  }
  return Buffer.concat([Buffer.from(`YUV4MPEG2 W${w} H${h} F10:1 Ip A1:1 C420jpeg\nFRAME\n`), light, Buffer.alloc((w * h) / 2, 128)]);
}

describe('bağlantı', () => {
  it('bağlantı yokken karşılama açılır; yanlış token reddedilir, doğrusu gökyüzünü açar', async () => {
    await makeRepo('karsilama');
    const { page } = await device('karsilama', 'telefon', { connected: false });
    await page.goto('');
    await page.waitFor('text=hoş geldin');
    await page.fill('input[type=text]', 'deneme/karsilama');
    await page.fill('input[type=password]', 'yanlis');
    await page.click('text=Bağlan');
    await page.waitFor('[role=alert], .callout-warn');
    await page.fill('input[type=password]', 'deneme-token');
    await page.click('text=Bağlan');
    await page.waitFor('.hub');
  });

  it('telefon karekodla bağlanır, kamerayla da fotoğrafla da; karekod ile kod aynı anda görünmez', async () => {
    await makeRepo('karekod');
    const a = await device('karekod', 'bilgisayar');
    await a.page.goto('#/ayarlar');
    await a.page.click('text=Karekod göster');
    await a.page.waitFor('.pair svg');
    expect(await a.page.exists('.pair-code')).toBe(false);
    const png = await a.page.eval<string>(`await (async () => {
      const svg = document.querySelector('.pair svg').cloneNode(true);
      svg.setAttribute('width', 600); svg.setAttribute('height', 600); svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      const img = new Image();
      img.src = 'data:image/svg+xml;base64,' + btoa(new XMLSerializer().serializeToString(svg).replace(/[^\\x00-\\x7f]/g, ''));
      await img.decode();
      const cv = document.createElement('canvas');
      cv.width = cv.height = 600;
      cv.getContext('2d').drawImage(img, 0, 0, 600, 600);
      return cv.toDataURL('image/png').split(',')[1];
    })()`);
    const qr = await a.page.eval<{ squares: string; size: number }>(
      `(() => { const s = document.querySelector('.pair svg'); return { squares: s.querySelector('path').getAttribute('d'), size: Number(s.getAttribute('viewBox').split(' ')[2]) }; })()`,
    );
    await a.page.click('text=Okudu, kodu göster');
    expect(await a.page.exists('.pair svg')).toBe(false);
    const code = await a.page.text('.pair-code');
    const file = path.join(repoDir('karekod'), '..', 'karekod.png');
    writeFileSync(file, Buffer.from(png, 'base64'));

    const b = await device('karekod', 'telefon', { connected: false });
    await b.page.goto('');
    await b.page.waitFor('text=hoş geldin');
    const { root } = await b.page.cdp('DOM.getDocument');
    const { nodeId } = await b.page.cdp('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[type=file]' });
    await b.page.cdp('DOM.setFileInputFiles', { nodeId, files: [path.resolve(file)] });
    await b.page.waitFor('.pair-input');
    await b.page.fill('.pair-input', code);
    await b.page.click('text=Bağlan');
    await b.page.waitFor('.hub');

    const film = path.join(repoDir('karekod'), '..', 'karekod.y4m');
    writeFileSync(film, cameraFilm(qr.squares, qr.size));
    const c = await device('karekod', 'telefon', {
      connected: false,
      args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${path.resolve(film)}`],
    });
    await c.page.goto('');
    await c.page.waitFor('text=hoş geldin');
    await c.page.click('text=Karekodu tara');
    await c.page.waitFor('.pair-input', 12_000);
    await c.page.fill('.pair-input', code.toLowerCase());
    await c.page.click('text=Bağlan');
    await c.page.waitFor('.hub');
    for (const { page } of [a, b, c]) expect(realErrors(page)).toEqual([]);
  });

  it('süresi dolan token: ne yapılacağı ana sayfada yazar, Ayarlar’da yenilenir, bekleyen cevap gider', async () => {
    await makeRepo('token');
    const { page } = await device('token', 'telefon');
    await page.waitFor('.hub');
    await page.eval(`(() => { const c = JSON.parse(localStorage.getItem('merak.baglanti')); c.token = 'suresi-dolmus'; localStorage.setItem('merak.baglanti', JSON.stringify(c)); })()`);
    await page.reload();
    await page.waitFor('.sync[data-state=hata]');
    await page.goto('#/calis');
    await answerNew(page);
    await page.goto('#/bugun');
    await page.waitFor('text=1 kayıt bu cihazda bekliyor');
    await page.click('text=Bağlantıyı yenile');
    // Düzeltecek bölümler başta; kayıtlı token ekrana hiç konmaz
    await page.waitFor('input[type=password]');
    expect(await page.eval(`[...document.querySelectorAll('.part h2')].slice(0, 2).map((h) => h.textContent)`)).toEqual([
      'Başka cihazından yenile',
      'Bağlantı',
    ]);
    expect(await page.eval(`document.documentElement.outerHTML.includes('suresi-dolmus')`)).toBe(false);
    await page.fill('input[type=password]', 'deneme-token');
    await page.click('text=Kaydet');
    await page.waitFor('.hub');
    await until('bekleyen cevap', () => reviews('token').length === 1);
    expect(reviews('token')[0].file).toMatch(/-telefon\.jsonl$/);
    await page.waitFor('text=bekleyen 1 kayıt gönderildi');
  });

  it('cihazdan çıkınca token, kartlar ve kayıtlar tarayıcıda kalmaz', async () => {
    await makeRepo('cikis');
    const { page } = await device('cikis', 'bilgisayar');
    await page.goto('#/ayarlar');
    await page.waitFor('text=Bu cihazdan çık');
    await page.eval('window.confirm = () => true');
    await page.click('text=Bu cihazdan çık');
    await page.waitFor('text=hoş geldin');
    const left = await page.eval<{ token: string; keys: number }>(`await (async () => {
      const db = await new Promise((ok, no) => { const r = indexedDB.open('merak'); r.onsuccess = () => ok(r.result); r.onerror = no; });
      const keys = await new Promise((ok) => { const r = db.transaction('onbellek').objectStore('onbellek').getAllKeys(); r.onsuccess = () => ok(r.result.length); });
      db.close();
      return { token: JSON.parse(localStorage.getItem('merak.baglanti') ?? '{}').token ?? '', keys };
    })()`);
    expect(left).toEqual({ token: '', keys: 0 });
  });
});
