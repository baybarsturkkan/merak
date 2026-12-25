import { createHash } from 'node:crypto';
import { b64decode, b64encode } from '../src/store/types';

/** Bellekte çalışan küçük bir GitHub API taklidi */
export class FakeGitHub {
  files = new Map<string, { sha: string; content: string }>();
  calls: string[] = [];
  token = 'gizli';
  /** Token'ın depoya erişimi kaldırılmış: GitHub 404 döner */
  hidden = false;
  /** İçerikler sha ile saklanır: eski bir liste gösterilirse eski içerik de okunur */
  private blobs = new Map<string, string>();

  put(path: string, content: string) {
    const sha = createHash('sha1').update(content).digest('hex');
    this.blobs.set(sha, content);
    this.files.set(path, { sha, content });
  }

  fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    const p = url.pathname.replace('/repos/ben/veri', '');
    this.calls.push(`${method} ${p}`);
    const auth = (init?.headers as Record<string, string>)?.Authorization;
    if (auth !== `Bearer ${this.token}`) return json(401, { message: 'Bad credentials' });

    if (this.hidden) return json(404, { message: 'Not Found' });
    if (p === '') return json(200, { default_branch: 'main', private: true, permissions: { push: true } });
    if (p.startsWith('/git/trees/')) {
      return json(200, { tree: [...this.files].map(([path, f]) => ({ path, type: 'blob', sha: f.sha })) });
    }
    if (p.startsWith('/git/blobs/')) {
      const sha = p.split('/').pop();
      const content = this.blobs.get(sha!);
      return content === undefined ? json(404, {}) : json(200, { content: b64encode(content), encoding: 'base64' });
    }
    if (p.startsWith('/contents/')) {
      const path = decodeURIComponent(p.slice('/contents/'.length));
      const f = this.files.get(path);
      if (method === 'GET') {
        return f ? json(200, { sha: f.sha, content: b64encode(f.content), size: f.content.length }) : json(404, {});
      }
      const body = JSON.parse(String(init!.body));
      if (f && !body.sha) return json(422, { message: 'sha wasn\'t supplied' });
      if (f && body.sha !== f.sha) return json(409, { message: 'conflict' });
      this.put(path, b64decode(body.content));
      return json(201, { content: { sha: this.files.get(path)!.sha } });
    }
    return json(404, {});
  };
}

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}
