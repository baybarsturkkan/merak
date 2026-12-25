/**
 * Deneme laboratuvarı: yayındaki uygulamanın ve GitHub’ın yerel taklidi.
 *
 * - `/merak/` altında üretim derlemesini GitHub Pages gibi sunar (gzip, ETag, bilinmeyen yolda 404).
 *   `http://<ad>.localhost:<port>/merak/` adresi her deneyene ayrı bir köken verir; `<dizin>/siteler/<ad>`
 *   varsa o sürüm sunulur (uygulama güncellemesini denemek için).
 * - GitHub REST API’sinin uygulamanın kullandığı parçasını taklit eder: depo, ağaç, blob, içerik okuma ve yazma;
 *   SHA çakışması, izinler, CORS. Depolar diskte dosya olarak durur: `<dizin>/depolar/<sahip>__<ad>/`.
 * - İstenirse arıza çıkarır: gecikme, 500, istek sınırı, “yazıldı ama yanıt kayboldu”.
 *
 * Gerçek veriye ve gerçek GitHub’a dokunmaz. Yalnızca bu bilgisayardan erişilir; depo ve şablon adları denetlenir,
 * denetim komutları JSON başlığı ister. Yoksa sunucu açıkken gezilen bir site, gizli bir formla klasör sildirebilirdi.
 */
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

export interface LabOptions {
  port?: number;
  /** Üretim derlemesi (vite build çıktısı) */
  site?: string;
  /** Depoların, şablonların ve günlüklerin durduğu klasör */
  dir: string;
}

export interface Lab {
  port: number;
  url: string;
  dir: string;
  close(): Promise<void>;
}

/** Sunucunun çıkaracağı arıza. `yol`, `/repos/<depo>` sonrasına uygulanan düzenli ifadedir. */
export interface Fault {
  /** GET, PUT ya da * */
  method?: string;
  yol?: string;
  /** Dönülecek durum kodu; yoksa istek olağan biçimde işlenir (yalnızca gecikme) */
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
  /** Yanıttan önce beklenecek süre (ms) */
  delay?: number;
  /** Bağlantıyı yanıtsız kopar */
  drop?: boolean;
  /** Önce isteği gerçekten uygula, sonra arızayı döndür: “yazıldı ama yanıt gelmedi” */
  after?: boolean;
  /** Kaç kez; verilmezse kaldırılana kadar */
  times?: number;
}

/** Taklit GitHub’ın tanıdığı token’lar */
export const TOKENS = {
  'deneme-token': { push: true },
  'salt-okunur': { push: false },
} as Record<string, { push: boolean }>;

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/vnd.microsoft.icon',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.woff2': 'font/woff2',
};

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Expose-Headers':
    'ETag, Link, Location, Retry-After, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Used, X-RateLimit-Resource, X-RateLimit-Reset',
};

/** Git’in blob kimliği: aynı içerik her zaman aynı SHA’yı verir */
export function blobSha(content: Buffer): string {
  return createHash('sha1').update(`blob ${content.length}\0`).update(content).digest('hex');
}

/** Depo klasörü; adı “sahip/ad” biçiminde olmayan istek `depolar` dışına çıkabileceği için reddedilir */
function repoDir(dir: string, repo: string): string {
  if (!/^[\w-][\w.-]*\/[\w-][\w.-]*$/.test(repo)) throw new Error('geçersiz depo adı');
  return path.join(dir, 'depolar', repo.toLowerCase().replace('/', '__'));
}

function walk(root: string, rel = ''): string[] {
  const here = path.join(root, rel);
  if (!existsSync(here)) return [];
  return readdirSync(here, { withFileTypes: true }).flatMap((d) => {
    const p = rel ? `${rel}/${d.name}` : d.name;
    return d.isDirectory() ? walk(root, p) : d.name.endsWith('.tmp') ? [] : [p];
  });
}

/** Depoyu bir şablondan (`<dizin>/sablonlar/<ad>`) baştan kurar */
export function createRepo(dir: string, repo: string, template = 'yeni'): string {
  if (!/^[\w-]+$/.test(template)) throw new Error('geçersiz şablon adı');
  const from = path.join(dir, 'sablonlar', template);
  if (template !== 'bos' && !existsSync(from)) throw new Error(`şablon yok: ${template}`);
  const to = repoDir(dir, repo);
  rmSync(to, { recursive: true, force: true });
  mkdirSync(to, { recursive: true });
  if (template !== 'bos') cpSync(from, to, { recursive: true });
  return to;
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

interface Reply {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
}

export async function startLab(opts: LabOptions): Promise<Lab> {
  const dir = path.resolve(opts.dir);
  const site = path.resolve(opts.site ?? 'dist');
  mkdirSync(path.join(dir, 'depolar'), { recursive: true });
  const faults = new Map<string, Fault[]>();
  const zipped = new Map<string, Buffer>();

  const note = (repo: string, line: string) =>
    appendFileSync(`${repoDir(dir, repo)}.gunluk`, `${new Date().toISOString()} ${line}\n`);

  /** GitHub REST API’sinin uygulamanın kullandığı bölümü */
  function github(method: string, repo: string, rest: string, query: URLSearchParams, auth: string, body: string): Reply {
    const token = auth.replace(/^Bearer /, '');
    const who = TOKENS[token];
    if (!who) return { status: 401, body: { message: 'Bad credentials', status: '401' } };
    const root = repoDir(dir, repo);
    if (!existsSync(root)) return { status: 404, body: { message: 'Not Found', status: '404' } };
    const files = () => walk(root).map((p) => ({ path: p, content: readFileSync(path.join(root, p)) }));

    if (rest === '' && method === 'GET') {
      return {
        status: 200,
        body: {
          full_name: repo,
          private: true,
          default_branch: 'main',
          permissions: { admin: false, maintain: false, push: who.push, triage: who.push, pull: true },
        },
      };
    }
    const tree = rest.match(/^\/git\/trees\/([^/]+)$/);
    if (tree && method === 'GET') {
      const all = files();
      if (!all.length) return { status: 409, body: { message: 'Git Repository is empty.', status: '409' } };
      if (decodeURIComponent(tree[1]) !== 'main') return { status: 404, body: { message: 'Not Found', status: '404' } };
      const dirs = [...new Set(all.map((f) => path.posix.dirname(f.path)).filter((d) => d !== '.'))];
      return {
        status: 200,
        body: {
          sha: blobSha(Buffer.from(all.map((f) => blobSha(f.content)).join())),
          truncated: false,
          tree: [
            ...dirs.map((d) => ({ path: d, mode: '040000', type: 'tree', sha: blobSha(Buffer.from(d)) })),
            ...all.map((f) => ({ path: f.path, mode: '100644', type: 'blob', sha: blobSha(f.content), size: f.content.length })),
          ],
        },
      };
    }
    const blob = rest.match(/^\/git\/blobs\/([0-9a-f]{40})$/);
    if (blob && method === 'GET') {
      const f = files().find((x) => blobSha(x.content) === blob[1]);
      if (!f) return { status: 404, body: { message: 'Not Found', status: '404' } };
      // GitHub, base64 metni 60 karakterde bir satıra böler
      const content = f.content.toString('base64').replace(/(.{60})/g, '$1\n');
      return { status: 200, body: { sha: blob[1], size: f.content.length, content, encoding: 'base64' } };
    }
    const contents = rest.match(/^\/contents\/(.+)$/);
    if (contents) {
      const rel = contents[1].split('/').map(decodeURIComponent).join('/');
      const file = path.join(root, rel);
      if (!file.startsWith(root + path.sep)) return { status: 422, body: { message: 'path contains a malformed path component' } };
      const now = existsSync(file) ? readFileSync(file) : null;
      if (method === 'GET') {
        const ref = query.get('ref');
        if (!now || (ref && ref !== 'main')) return { status: 404, body: { message: 'Not Found', status: '404' } };
        const big = now.length > 1_000_000;
        return {
          status: 200,
          body: {
            type: 'file',
            name: path.basename(rel),
            path: rel,
            sha: blobSha(now),
            size: now.length,
            encoding: big ? 'none' : 'base64',
            content: big ? '' : now.toString('base64').replace(/(.{60})/g, '$1\n'),
          },
        };
      }
      if (method === 'PUT') {
        if (!who.push) return { status: 403, body: { message: 'Resource not accessible by personal access token', status: '403' } };
        const b = JSON.parse(body) as { message?: string; content?: string; sha?: string; branch?: string };
        if (b.message === undefined || b.content === undefined) return { status: 422, body: { message: 'Invalid request.' } };
        if (b.branch && b.branch !== 'main') return { status: 404, body: { message: `Branch ${b.branch} not found`, status: '404' } };
        if (now && !b.sha) return { status: 422, body: { message: 'Invalid request.\n\n"sha" wasn\'t supplied.', status: '422' } };
        if (b.sha && (!now || blobSha(now) !== b.sha)) {
          return { status: 409, body: { message: `${rel} does not match ${b.sha}`, status: '409' } };
        }
        const next = Buffer.from(b.content, 'base64');
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(`${file}.tmp`, next);
        renameSync(`${file}.tmp`, file);
        note(repo, `COMMIT ${rel} ${blobSha(next).slice(0, 7)} “${b.message}”`);
        return {
          status: now ? 200 : 201,
          body: { content: { name: path.basename(rel), path: rel, sha: blobSha(next), size: next.length }, commit: { message: b.message } },
        };
      }
    }
    return { status: 404, body: { message: 'Not Found', status: '404' } };
  }

  async function api(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const m = url.pathname.match(/^\/repos\/([^/]+\/[^/]+)(\/.*)?$/);
    const send = (r: Reply) => {
      const text = r.body === undefined ? '' : JSON.stringify(r.body);
      res.writeHead(r.status, {
        ...CORS,
        'Content-Type': 'application/json; charset=utf-8',
        'X-RateLimit-Limit': '5000',
        'X-RateLimit-Remaining': '4990',
        ...r.headers,
      });
      res.end(text);
    };
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        ...CORS,
        'Access-Control-Allow-Headers':
          'Authorization, Content-Type, If-Match, If-Modified-Since, If-None-Match, If-Unmodified-Since, Accept-Encoding, X-GitHub-OTP, X-Requested-With, User-Agent, GraphQL-Features, X-Github-Next-Global-ID, X-GitHub-Api-Version',
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE',
        'Access-Control-Max-Age': '86400',
      });
      return void res.end();
    }
    if (!m || !/^[\w-][\w.-]*\/[\w-][\w.-]*$/.test(m[1])) return send({ status: 404, body: { message: 'Not Found' } });
    const repo = m[1];
    const rest = m[2] ?? '';
    const body = await readBody(req);
    const run = () => github(req.method ?? 'GET', repo, rest, url.searchParams, req.headers.authorization ?? '', body);

    const list = faults.get(repo.toLowerCase()) ?? [];
    const f = list.find(
      (x) =>
        (x.times === undefined || x.times > 0) &&
        (!x.method || x.method === '*' || x.method === req.method) &&
        (!x.yol || new RegExp(x.yol).test(rest)),
    );
    if (f) {
      if (f.times !== undefined) f.times--;
      if (f.after) run();
      if (f.delay) await sleep(f.delay);
      if (existsSync(repoDir(dir, repo))) note(repo, `ARIZA ${req.method} ${rest || '/'} → ${f.drop ? 'koptu' : (f.status ?? 'gecikme')}`);
      if (f.drop) return void req.socket.destroy();
      if (f.status) return send({ status: f.status, body: f.body ?? { message: 'arıza' }, headers: f.headers });
    }
    const reply = run();
    if (existsSync(repoDir(dir, repo))) note(repo, `${req.method} ${rest || '/'} → ${reply.status}`);
    send(reply);
  }

  /** Laboratuvar denetimi: depo kurma, arıza verme */
  async function control(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const send = (code: number, body: unknown) => {
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(body));
    };
    // HTML formu bu başlığı gönderemez, başka sitenin betiği de izin almadan gönderemez
    if (req.method !== 'POST' || !/^application\/json\b/i.test(req.headers['content-type'] ?? '')) {
      return send(415, { hata: 'POST ve application/json gerekli' });
    }
    try {
      const b = JSON.parse((await readBody(req)) || '{}') as { depo?: string; sablon?: string; arizalar?: Fault[] };
      if (url.pathname === '/lab/depo') {
        if (!b.depo?.includes('/')) return send(400, { hata: 'depo: "sahip/ad"' });
        faults.delete(b.depo.toLowerCase());
        return send(200, { klasor: createRepo(dir, b.depo, b.sablon) });
      }
      if (url.pathname === '/lab/ariza') {
        if (!b.depo) return send(400, { hata: 'depo gerekli' });
        faults.set(b.depo.toLowerCase(), b.arizalar ?? []);
        return send(200, { arizalar: b.arizalar ?? [] });
      }
      return send(404, { hata: 'bilinmeyen komut' });
    } catch (e) {
      return send(500, { hata: (e as Error).message });
    }
  }

  function page(req: IncomingMessage, res: ServerResponse, url: URL): void {
    const own = path.join(dir, 'siteler', (req.headers.host ?? '').split('.')[0]);
    const root = existsSync(own) ? own : site;
    if (url.pathname === '/' || url.pathname === '/merak') {
      res.writeHead(302, { Location: '/merak/' });
      return void res.end();
    }
    let rel = decodeURIComponent(url.pathname.replace(/^\/merak\//, ''));
    if (rel === '' || rel.endsWith('/')) rel += 'index.html';
    const file = path.join(root, rel);
    if (!url.pathname.startsWith('/merak/') || !file.startsWith(root + path.sep) || !existsSync(file) || statSync(file).isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      return void res.end('<h1>404</h1>');
    }
    const content = readFileSync(file);
    const etag = `"${blobSha(content).slice(0, 16)}"`;
    const head: Record<string, string> = {
      'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream',
      'Cache-Control': 'max-age=600',
      ETag: etag,
    };
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, head);
      return void res.end();
    }
    if (/\.(html|js|css|svg|json|webmanifest)$/.test(file) && /gzip/.test(req.headers['accept-encoding'] ?? '')) {
      const gz = zipped.get(etag) ?? gzipSync(content);
      zipped.set(etag, gz);
      res.writeHead(200, { ...head, 'Content-Encoding': 'gzip', 'Content-Length': String(gz.length) });
      return void res.end(gz);
    }
    res.writeHead(200, { ...head, 'Content-Length': String(content.length) });
    res.end(content);
  }

  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const fail = (e: unknown) => {
      if (!res.headersSent) res.writeHead(500, CORS);
      res.end(String(e));
    };
    if (url.pathname.startsWith('/repos/')) void api(req, res, url).catch(fail);
    else if (url.pathname.startsWith('/lab/')) void control(req, res, url).catch(fail);
    else {
      try {
        page(req, res, url);
      } catch (e) {
        fail(e);
      }
    }
  });
  await new Promise<void>((ok, no) => {
    server.once('error', no);
    server.listen(opts.port ?? 0, '127.0.0.1', () => ok());
  });
  const port = (server.address() as { port: number }).port;
  return {
    port,
    dir,
    url: `http://localhost:${port}/merak/`,
    close: () =>
      new Promise((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  const dir = arg('dizin') ?? '.lab';
  const { makeTemplates } = await import('./gecmis.ts');
  const templates = makeTemplates(path.join(dir, 'sablonlar'));
  const lab = await startLab({ port: Number(arg('port') ?? 4180), dir, site: arg('site') });
  console.log(`Laboratuvar: ${lab.url} (klasör: ${lab.dir}; şablonlar: ${templates.join(', ') || 'yalnızca bos'})`);
}
