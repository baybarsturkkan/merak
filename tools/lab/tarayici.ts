/**
 * Gerçek Chrome’u komutla kullanan küçük sürücü (ek paket istemez; DevTools protokolüyle konuşur).
 *
 * Laboratuvarla (sunucu.ts) birlikte çalışır: sayfanın `https://api.github.com` istekleri yerel GitHub
 * taklidine yönlendirilir, gerçek GitHub’a hiçbir istek gitmez. Tıklamalar gerçek fare/dokunma olayıdır;
 * başka bir öğenin altında kalan düğmeye tıklamak hata verir.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

type Json = Record<string, unknown>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const CHROME = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium-browser',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];

export function findChrome(): string | null {
  return CHROME.find((p) => p && existsSync(p)) ?? null;
}

const PHONE_UA =
  'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Mobile Safari/537.36';

const KEYS: Record<string, [code: string, vk: number, text?: string]> = {
  Enter: ['Enter', 13, '\r'],
  Tab: ['Tab', 9],
  Escape: ['Escape', 27],
  Backspace: ['Backspace', 8],
  Delete: ['Delete', 46],
  Space: ['Space', 32, ' '],
  ArrowLeft: ['ArrowLeft', 37],
  ArrowUp: ['ArrowUp', 38],
  ArrowRight: ['ArrowRight', 39],
  ArrowDown: ['ArrowDown', 40],
  Home: ['Home', 36],
  End: ['End', 35],
  PageUp: ['PageUp', 33],
  PageDown: ['PageDown', 34],
};
const MODS: Record<string, number> = { Alt: 1, Control: 2, Meta: 4, Shift: 8 };

export interface OpenOptions {
  /** Laboratuvar adresi, ör. http://localhost:4180/merak/ */
  url: string;
  /** Kalıcı profil klasörü: yerel depolama, IndexedDB ve service worker açılışlar arasında korunur */
  profile: string;
  /** Ekran görüntülerinin yazılacağı klasör */
  shots?: string;
  width?: number;
  height?: number;
  dpr?: number;
  /** Telefon: dokunma olayları, telefon tarayıcısı kimliği */
  mobile?: boolean;
  /** Uygulamanın gördüğü an (ör. "2027-01-15T09:30"); saat bu andan işlemeye devam eder */
  now?: string;
  /** Ör. "Europe/Istanbul" */
  timezone?: string;
  /** prefers-* taklidi: { 'prefers-reduced-motion': 'reduce', 'prefers-color-scheme': 'light', 'forced-colors': 'active' } */
  media?: Record<string, string>;
  /** Bütün oturumun süre sınırı (ms); dolunca tarayıcı kapanır ve betik hata koduyla biter */
  timeout?: number;
  headless?: boolean;
  /** Chrome’a eklenecek seçenekler (ör. sahte kamera) */
  args?: string[];
  /** Wikimedia görselleri yerine çizilmiş bir görsel ver: testler ağ istemesin */
  fakeImages?: boolean;
}

export interface NetEntry {
  url: string;
  method: string;
  status?: number;
  type?: string;
  bytes?: number;
  failed?: string;
  fromSW?: boolean;
}

/** Sayfada çalışır: hedefi bulur. "text=…" görünen metne, diğerleri CSS seçicisine bakar. */
const FIND = `((target) => {
  const vis = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden'; };
  if (!target.startsWith('text=')) return [...document.querySelectorAll(target)].find(vis) ?? document.querySelector(target);
  const want = target.slice(5).replace(/\\s+/g, ' ').trim();
  const act = 'button,a,label,summary,select,input,textarea,[role=button],[role=option],[role=radio],[role=tab],[role=link]';
  const name = (e) => (e.innerText || e.getAttribute('aria-label') || e.value || '').replace(/\\s+/g, ' ').trim();
  const hits = [...document.querySelectorAll(act + ',h1,h2,h3,h4,p,li,span,strong,small,legend,div,td,dt,dd')]
    .filter((e) => vis(e) && (name(e).includes(want) || (e.getAttribute('aria-label') ?? '').includes(want)));
  const rank = (e) => (e.matches(act) ? 0 : 2) + (name(e) === want || e.getAttribute('aria-label') === want ? 0 : 1);
  return hits.sort((a, b) => rank(a) - rank(b) || name(a).length - name(b).length)[0] ?? null;
})`;

export class Page {
  /** Konsol hataları, uyarıları ve yakalanmamış hatalar */
  readonly errors: string[] = [];
  /** Yapılan istekler */
  readonly requests: NetEntry[] = [];
  private byId = new Map<string, NetEntry>();
  private inflight = new Set<string>();
  private clockScript?: string;
  private lastNet = 0;
  closed = false;

  constructor(
    private b: Browser,
    readonly targetId: string,
    readonly session: string,
  ) {}

  /** Herhangi bir DevTools komutu */
  cdp<T = Any>(method: string, params: Json = {}): Promise<T> {
    return this.b.send<T>(method, params, this.session);
  }

  /** @internal */
  onEvent(method: string, p: Any): void {
    if (method === 'Runtime.exceptionThrown') {
      this.errors.push(`HATA ${p.exceptionDetails.exception?.description ?? p.exceptionDetails.text}`);
    } else if (method === 'Runtime.consoleAPICalled' && ['error', 'warning', 'assert'].includes(p.type)) {
      this.errors.push(`${p.type}: ${p.args.map((a: Any) => a.value ?? a.description).join(' ')}`);
    } else if (method === 'Log.entryAdded' && ['error', 'warning'].includes(p.entry.level)) {
      this.errors.push(`${p.entry.level} [${p.entry.source}] ${p.entry.text} ${p.entry.url ?? ''}`.trim());
    } else if (method === 'Network.requestWillBeSent') {
      this.lastNet = Date.now();
      if (p.request.url.startsWith('data:') || p.request.url.startsWith('blob:')) return;
      const e: NetEntry = { url: p.request.url, method: p.request.method, type: p.type };
      this.byId.set(p.requestId, e);
      this.requests.push(e);
      this.inflight.add(p.requestId);
    } else if (method === 'Network.responseReceived') {
      const e = this.byId.get(p.requestId);
      if (e) Object.assign(e, { status: p.response.status, fromSW: p.response.fromServiceWorker || undefined });
    } else if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') {
      this.lastNet = Date.now();
      this.inflight.delete(p.requestId);
      const e = this.byId.get(p.requestId);
      if (e && p.encodedDataLength !== undefined) e.bytes = p.encodedDataLength;
      if (e && p.errorText) e.failed = p.errorText;
    }
  }

  /** Sayfada bir ifade çalıştırır; `await` kullanılabilir, sonuç JSON’a çevrilebilir olmalı */
  async eval<T = Any>(expression: string): Promise<T> {
    const r = await this.cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, replMode: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(`sayfada hata: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
    return r.result.value as T;
  }

  /** "#/okuma" gibi bir bölüme ya da tam adrese gider ve sayfanın durulmasını bekler */
  async goto(to = ''): Promise<void> {
    const url = /^https?:|^about:/.test(to) ? to : this.b.opts.url + to;
    await this.cdp('Page.navigate', { url });
    await this.settle();
  }

  async reload(): Promise<void> {
    await this.cdp('Page.reload');
    await this.settle();
  }

  /** Ağ ve çizim durulana kadar bekler (en çok `max` ms) */
  async settle(quiet = 350, max = 8000): Promise<void> {
    const end = Date.now() + max;
    await wait(80);
    while (Date.now() < end) {
      const ready = await this.eval<boolean>(`document.readyState === 'complete'`).catch(() => false);
      if (ready && this.inflight.size === 0 && Date.now() - this.lastNet > quiet) break;
      await wait(60);
    }
    await this.eval(`await new Promise((r) => { const t = setTimeout(r, 300); requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(t); r(); })); })`).catch(() => {});
  }

  /** Görünen metin */
  text(selector = 'body'): Promise<string> {
    return this.eval(`document.querySelector(${JSON.stringify(selector)})?.innerText ?? ''`);
  }

  async exists(target: string): Promise<boolean> {
    return this.eval(`!!${FIND}(${JSON.stringify(target)})`);
  }

  /** Hedef görünene kadar bekler */
  async waitFor(target: string, ms = 6000): Promise<void> {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (await this.exists(target).catch(() => false)) return;
      await wait(80);
    }
    throw new Error(`beklenen öğe gelmedi: ${target}`);
  }

  private async point(target: string): Promise<[number, number]> {
    const r = await this.eval<{ x: number; y: number; cover?: string } | null>(`(() => {
      const e = ${FIND}(${JSON.stringify(target)});
      if (!e) return null;
      const r0 = e.getBoundingClientRect();
      if (r0.top < 0 || r0.bottom > innerHeight || r0.left < 0 || r0.right > innerWidth) e.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      const look = () => {
        const r = e.getBoundingClientRect();
        const x = r.x + r.width / 2, y = r.y + r.height / 2;
        const top = document.elementFromPoint(x, y);
        const ok = top && (e.contains(top) || top.contains(e) || top.closest('label')?.contains(e) || e.closest('label')?.contains(top));
        return { x, y, ...(ok ? {} : { cover: top ? top.outerHTML.slice(0, 160) : 'ekran dışı' }) };
      };
      const first = look();
      if (!first.cover) return first;
      // Sabit çubuğun altında kaldıysa insan da biraz kaydırırdı
      e.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      return look();
    })()`);
    if (!r) throw new Error(`öğe yok: ${target}`);
    if (r.cover) throw new Error(`öğe tıklanamıyor (${target}); üstünde: ${r.cover}`);
    return [r.x, r.y];
  }

  /** Gerçek tıklama ya da dokunma. Hedef: CSS seçicisi veya "text=Görünen metin" */
  async click(target: string): Promise<void> {
    const [x, y] = await this.point(target);
    await this.clickAt(x, y);
  }

  async clickAt(x: number, y: number): Promise<void> {
    if (this.b.opts.mobile) {
      await this.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await this.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      await this.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      await this.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
      await this.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    }
    await wait(60);
    await this.settle(120, 2500);
  }

  async hover(target: string): Promise<void> {
    const [x, y] = await this.point(target);
    await this.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await wait(120);
  }

  /** Sürükleme (fare ya da parmak) */
  async drag(from: [number, number], to: [number, number], steps = 12): Promise<void> {
    const at = (i: number) => ({ x: from[0] + ((to[0] - from[0]) * i) / steps, y: from[1] + ((to[1] - from[1]) * i) / steps });
    const touch = this.b.opts.mobile;
    const fire = (type: string, i: number) =>
      touch
        ? this.cdp('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [at(i)] })
        : this.cdp('Input.dispatchMouseEvent', { type, ...at(i), button: 'left', buttons: 1, clickCount: 1 });
    await fire(touch ? 'touchStart' : 'mousePressed', 0);
    for (let i = 1; i <= steps; i++) {
      await fire(touch ? 'touchMove' : 'mouseMoved', i);
      await wait(16);
    }
    await fire(touch ? 'touchEnd' : 'mouseReleased', steps);
    await wait(80);
  }

  /** Odaktaki alana yazar */
  async type(text: string): Promise<void> {
    await this.cdp('Input.insertText', { text });
    await wait(30);
  }

  /** Alanın içini boşaltıp yazar */
  async fill(target: string, text: string): Promise<void> {
    await this.click(target);
    await this.eval(`(() => { const e = document.activeElement; if (e && 'select' in e) e.select(); })()`);
    if (text) await this.type(text);
    else await this.press('Backspace');
  }

  /** Tuş: "Enter", "Shift+Tab", "Control+z", "1" */
  async press(combo: string): Promise<void> {
    const parts = combo === '+' ? ['+'] : combo.split('+');
    const key = parts.pop()!;
    const modifiers = parts.reduce((a, m) => a + (MODS[m] ?? 0), 0);
    const [code, vk, text] = KEYS[key] ?? [
      /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : /^\d$/.test(key) ? `Digit${key}` : '',
      key.toUpperCase().charCodeAt(0),
      key,
    ];
    const ev = { key: key === 'Space' ? ' ' : key, code, windowsVirtualKeyCode: vk, modifiers };
    const typed = modifiers & ~MODS.Shift ? undefined : text;
    await this.cdp('Input.dispatchKeyEvent', { type: typed ? 'keyDown' : 'rawKeyDown', ...ev, ...(typed ? { text: typed } : {}) });
    await this.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...ev });
    await wait(40);
    await this.settle(100, 2000);
  }

  /** Ekran görüntüsü; dosyanın tam yolunu döner */
  async shot(name: string, opts: { full?: boolean; selector?: string } = {}): Promise<string> {
    const dir = this.b.opts.shots ?? path.join(this.b.opts.profile, '..', 'resim');
    mkdirSync(dir, { recursive: true });
    let clip: Json | undefined;
    if (opts.full) {
      const s = await this.eval<{ w: number; h: number }>(`({ w: innerWidth, h: document.documentElement.scrollHeight })`);
      clip = { x: 0, y: 0, width: s.w, height: Math.min(s.h, 12000), scale: 1 };
    } else if (opts.selector) {
      const r = await this.eval<{ x: number; y: number; width: number; height: number }>(
        `(() => { const r = ${FIND}(${JSON.stringify(opts.selector)}).getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height }; })()`,
      );
      clip = { ...r, scale: 1 };
    }
    // Arkadaki sekme çizilmez; görüntü beklerken takılmasın
    await this.cdp('Page.bringToFront');
    const r = await this.cdp('Page.captureScreenshot', { format: 'jpeg', quality: 82, ...(clip ? { clip, captureBeyondViewport: true } : {}) });
    const file = path.join(dir, `${name}.jpg`);
    writeFileSync(file, Buffer.from(r.data, 'base64'));
    return file;
  }

  async viewport(width: number, height: number, o: { dpr?: number; mobile?: boolean } = {}): Promise<void> {
    const mobile = o.mobile ?? this.b.opts.mobile ?? false;
    await this.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: o.dpr ?? this.b.opts.dpr ?? 1, mobile });
    await wait(150);
  }

  /** Çentik ve alt çubuk payı: env(safe-area-inset-…) */
  async insets(o: { top?: number; right?: number; bottom?: number; left?: number }): Promise<void> {
    const insets = Object.fromEntries(Object.entries(o).flatMap(([k, v]) => [[k, v], [`${k}Max`, v]]));
    await this.cdp('Emulation.setSafeAreaInsetsOverride', { insets });
    await wait(80);
  }

  async media(features: Record<string, string>): Promise<void> {
    await this.cdp('Emulation.setEmulatedMedia', { features: Object.entries(features).map(([name, value]) => ({ name, value })) });
    await wait(80);
  }

  /** Uygulamanın saatini ayarlar; bir sonraki yüklemede geçerli olur */
  async clock(now: string | null): Promise<void> {
    if (this.clockScript) await this.cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier: this.clockScript });
    this.clockScript = undefined;
    if (!now) return;
    const offset = new Date(now).getTime() - Date.now();
    const source = `(() => { const R = Date, now = () => R.now() + ${offset};
      globalThis.Date = new Proxy(R, {
        construct: (t, a, n) => Reflect.construct(t, a.length ? a : [now()], n),
        apply: () => new R(now()).toString(),
        get: (t, k) => (k === 'now' ? now : Reflect.get(t, k)),
      }); })();`;
    this.clockScript = (await this.cdp('Page.addScriptToEvaluateOnNewDocument', { source })).identifier;
  }

  /** Erişilebilirlik ağacı: ekran okuyucunun gördüğü metin */
  async ax(): Promise<string> {
    const { nodes } = await this.cdp<{ nodes: Any[] }>('Accessibility.getFullAXTree');
    const map = new Map(nodes.map((n) => [n.nodeId, n]));
    const out: string[] = [];
    const visit = (n: Any, depth: number) => {
      const role = n.role?.value;
      const name = String(n.name?.value ?? '').trim();
      const show = !n.ignored && !['none', 'generic', 'InlineTextBox', 'LineBreak'].includes(role) && !(role === 'StaticText' && !name);
      if (show) {
        const props = (n.properties ?? [])
          .filter((p: Any) => ['focused', 'disabled', 'expanded', 'checked', 'pressed', 'selected', 'level', 'required', 'invalid', 'live', 'modal'].includes(p.name))
          .filter((p: Any) => p.value?.value !== false && p.value?.value !== 'false' || ['expanded', 'checked', 'pressed'].includes(p.name))
          .map((p: Any) => `${p.name}=${p.value?.value}`);
        const value = n.value?.value !== undefined && n.value.value !== '' ? ` değer="${n.value.value}"` : '';
        const desc = n.description?.value ? ` açıklama="${n.description.value}"` : '';
        out.push(`${'  '.repeat(depth)}${role} "${name}"${value}${desc}${props.length ? ` [${props.join(' ')}]` : ''}`);
      }
      for (const c of n.childIds ?? []) {
        const child = map.get(c);
        if (child) visit(child, show ? depth + 1 : depth);
      }
    };
    if (nodes[0]) visit(nodes[0], 0);
    return out.join('\n');
  }

  async close(): Promise<void> {
    this.closed = true;
    await this.b.send('Target.closeTarget', { targetId: this.targetId }).catch(() => {});
  }
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class Browser {
  private id = 0;
  private waiting = new Map<number, { ok: (v: Any) => void; no: (e: Error) => void; method: string }>();
  private sessions = new Map<string, { type: string; page?: Page }>();
  private newPages: Array<(p: Page) => void> = [];
  readonly pages: Page[] = [];
  private isOffline = false;
  private timer?: ReturnType<typeof setTimeout>;
  private readonly kill = () => void this.proc.kill();

  private constructor(
    readonly opts: OpenOptions,
    private proc: ChildProcess,
    private ws: WebSocket,
  ) {}

  static async open(opts: OpenOptions): Promise<Browser> {
    const exe = findChrome();
    if (!exe) throw new Error('Chrome bulunamadı; CHROME_PATH ile yolunu ver');
    mkdirSync(opts.profile, { recursive: true });
    const proc = spawn(
      exe,
      [
        ...(opts.headless === false ? [] : ['--headless=new']),
        '--remote-debugging-port=0',
        `--user-data-dir=${path.resolve(opts.profile)}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--hide-scrollbars',
        '--mute-audio',
        '--disable-extensions',
        '--disable-sync',
        '--disable-component-update',
        '--disable-background-networking',
        '--disable-backgrounding-occluded-windows',
        '--disable-renderer-backgrounding',
        '--disable-features=Translate,OptimizationHints,MediaRouter',
        ...(process.env.CI ? ['--no-sandbox'] : []),
        '--window-size=1280,900',
        ...(opts.args ?? []),
        'about:blank',
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );
    const endpoint = await new Promise<string>((ok, no) => {
      let s = '';
      const t = setTimeout(() => no(new Error(`Chrome açılmadı: ${s.slice(0, 300)}`)), 20_000);
      proc.stderr!.on('data', (d) => {
        s += d;
        const m = s.match(/DevTools listening on (ws:\S+)/);
        if (m) {
          clearTimeout(t);
          ok(m[1]);
        }
      });
      proc.once('exit', () => no(new Error('Chrome hemen kapandı (aynı profil başka bir yerde açık olabilir)')));
    });
    const ws = new WebSocket(endpoint);
    await new Promise<void>((ok, no) => {
      ws.onopen = () => ok();
      ws.onerror = () => no(new Error('DevTools bağlantısı kurulamadı'));
    });
    const b = new Browser(opts, proc, ws);
    ws.onmessage = (e) => b.onMessage(JSON.parse(String(e.data)));
    process.once('exit', b.kill);
    b.timer = setTimeout(() => {
      console.error(`SÜRE DOLDU (${(opts.timeout ?? 110_000) / 1000} sn): tarayıcı kapatılıyor`);
      proc.kill();
      process.exit(3);
    }, opts.timeout ?? 110_000);
    const first = new Promise<Page>((r) => b.newPages.push(r));
    await b.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
    b.first = await first;
    return b;
  }

  send<T = Any>(method: string, params: Json = {}, sessionId?: string): Promise<T> {
    return new Promise<T>((ok, no) => {
      if (this.ws.readyState !== WebSocket.OPEN) return no(new Error('tarayıcı kapalı'));
      const id = ++this.id;
      const late = setTimeout(() => {
        this.waiting.delete(id);
        no(new Error(`${method}: 25 saniyede yanıt gelmedi`));
      }, 25_000);
      const end = <V,>(fn: (v: V) => void) => (v: V) => (clearTimeout(late), fn(v));
      this.waiting.set(id, { ok: end(ok), no: end(no), method });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }

  private onMessage(m: Any): void {
    if (m.id) {
      const w = this.waiting.get(m.id);
      this.waiting.delete(m.id);
      if (m.error) w?.no(new Error(`${w.method}: ${m.error.message}`));
      else w?.ok(m.result);
      return;
    }
    if (m.method === 'Target.attachedToTarget') void this.attach(m.params).catch(() => {});
    else if (m.method === 'Target.detachedFromTarget') this.sessions.delete(m.params.sessionId);
    else if (m.method === 'Fetch.requestPaused') void this.route(m.params, m.sessionId).catch(() => {});
    else if (m.method === 'Page.javascriptDialogOpening') {
      void this.send('Page.handleJavaScriptDialog', { accept: true }, m.sessionId).catch(() => {});
      this.sessions.get(m.sessionId)?.page?.errors.push(`pencere: ${m.params.type} “${m.params.message}” (kabul edildi)`);
    } else this.sessions.get(m.sessionId)?.page?.onEvent(m.method, m.params);
  }

  private async attach({ sessionId, targetInfo }: Any): Promise<void> {
    const type = targetInfo.type as string;
    const entry: { type: string; page?: Page } = { type };
    this.sessions.set(sessionId, entry);
    const s = (method: string, params: Json = {}) => this.send(method, params, sessionId).catch(() => {});
    await s('Network.enable', { maxPostDataSize: 50_000_000 });
    await s('Fetch.enable', {
      patterns: [
        { urlPattern: 'https://api.github.com/*' },
        ...(this.opts.fakeImages ? [{ urlPattern: 'https://*.wikimedia.org/*' }] : []),
      ],
    });
    if (this.isOffline) await s('Network.emulateNetworkConditions', OFFLINE);
    if (type === 'page') {
      const page = new Page(this, targetInfo.targetId, sessionId);
      entry.page = page;
      this.pages.push(page);
      const o = this.opts;
      await s('Page.enable');
      await s('Runtime.enable');
      await s('Log.enable');
      await s('Emulation.setDeviceMetricsOverride', {
        width: o.width ?? 1280,
        height: o.height ?? 860,
        deviceScaleFactor: o.dpr ?? 1,
        mobile: o.mobile ?? false,
      });
      if (o.mobile) {
        await s('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
        await s('Emulation.setUserAgentOverride', { userAgent: PHONE_UA, platform: 'Linux armv8l' });
      }
      if (o.timezone) await s('Emulation.setTimezoneOverride', { timezoneId: o.timezone });
      if (o.media) await page.media(o.media).catch(() => {});
      if (o.now) await page.clock(o.now).catch(() => {});
      // Arka plandaki sekme de görünür ve odaklı saysın: başsız tarayıcıda zamanlayıcılar kısılmasın
      await s('Emulation.setFocusEmulationEnabled', { enabled: true });
    }
    await s('Runtime.runIfWaitingForDebugger');
    if (entry.page) this.newPages.shift()?.(entry.page);
  }

  /** GitHub isteklerini laboratuvara iletir */
  private async route(p: Any, sessionId: string): Promise<void> {
    const fail = (errorReason: string) => this.send('Fetch.failRequest', { requestId: p.requestId, errorReason }, sessionId);
    if (this.isOffline) return void (await fail('InternetDisconnected'));
    const { request } = p;
    if (!request.url.startsWith('https://api.github.com')) {
      return void (await this.send(
        'Fetch.fulfillRequest',
        {
          requestId: p.requestId,
          responseCode: 200,
          responseHeaders: [
            { name: 'Content-Type', value: 'image/svg+xml' },
            { name: 'Access-Control-Allow-Origin', value: '*' },
          ],
          body: Buffer.from(FAKE_IMAGE).toString('base64'),
        },
        sessionId,
      ));
    }
    let body: string | undefined = request.postData;
    if (body === undefined && request.hasPostData) {
      body = (await this.send('Network.getRequestPostData', { requestId: p.networkId }, sessionId)).postData;
    }
    try {
      const target = request.url.replace('https://api.github.com', new URL(this.opts.url).origin.replace(/\/\/[^/:]+/, '//localhost'));
      const res = await fetch(target, { method: request.method, headers: request.headers, body });
      const bytes = Buffer.from(await res.arrayBuffer());
      const headers = [...res.headers].filter(([n]) => !/^(content-encoding|transfer-encoding|connection|keep-alive)$/i.test(n));
      await this.send(
        'Fetch.fulfillRequest',
        {
          requestId: p.requestId,
          responseCode: res.status,
          responseHeaders: headers.map(([name, value]) => ({ name, value })),
          body: bytes.toString('base64'),
        },
        sessionId,
      );
    } catch {
      await fail('ConnectionReset');
    }
  }

  /** Yeni sekme (aynı profil: depolama ortak) */
  async newPage(): Promise<Page> {
    const { first } = this;
    this.first = undefined;
    if (first) return first;
    const made = new Promise<Page>((r) => this.newPages.push(r));
    await this.send('Target.createTarget', { url: 'about:blank' });
    const page = await made;
    await page.cdp('Page.bringToFront');
    return page;
  }
  /** Chrome’un kendi açtığı ilk sekme; ilk newPage() onu verir */
  private first?: Page;

  /** Bütün sekmeleri ve service worker’ı çevrimdışı yapar */
  async offline(on: boolean): Promise<void> {
    this.isOffline = on;
    for (const id of this.sessions.keys()) {
      await this.send('Network.emulateNetworkConditions', on ? OFFLINE : ONLINE, id).catch(() => {});
    }
  }

  async close(): Promise<void> {
    clearTimeout(this.timer);
    process.off('exit', this.kill);
    const gone = new Promise<void>((r) => this.proc.once('exit', () => r()));
    await this.send('Browser.close').catch(() => {});
    await Promise.race([gone, wait(4000)]);
    this.proc.kill();
  }
}

const FAKE_IMAGE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="640" viewBox="0 0 960 640"><rect width="960" height="640" fill="#4a6a8c"/><circle cx="330" cy="280" r="150" fill="#ecd873"/><path d="M0 520 300 330l220 150 180-120 260 210v70H0z" fill="#23364d"/></svg>';

const OFFLINE = { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 };
const ONLINE = { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 };

/** Bağlantı ayarını doğrudan yazar ve uygulamayı açar (Ayarlar’daki formu atlar) */
export async function connect(page: Page, repo: string, device = 'deneme', token = 'deneme-token'): Promise<void> {
  await page.goto('');
  await page.eval(`localStorage.setItem('merak.baglanti', JSON.stringify(${JSON.stringify({ repo, token, device })}))`);
  await page.reload();
}
