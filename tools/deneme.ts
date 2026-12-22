/**
 * npm run deneme — uygulamayı verinin bir kopyasıyla açar (http://localhost:5174).
 * Çalışma, oyun ve ayar denemeleri gerçek olay günlüğüne yazılmaz. Kopya her açılışta tazelenir;
 * önceki denemeyi sürdürmek için: npm run deneme -- --surdur
 */
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { createServer } from 'vite';

const COPY = '.deneme';
if (!process.argv.includes('--surdur') || !existsSync(COPY)) {
  rmSync(COPY, { recursive: true, force: true });
  mkdirSync(COPY);
  for (const dir of ['kartlar', 'rehber', 'kayit']) {
    if (existsSync(`veri/${dir}`)) cpSync(`veri/${dir}`, `${COPY}/${dir}`, { recursive: true });
  }
}
process.env.MERAK_VERI = COPY;
const server = await createServer({ server: { port: 5174, strictPort: true } });
await server.listen();
server.printUrls();
console.log('  Veri kopyası: .deneme/ (gerçek kayıtlar değişmez)');
