import { useEffect, useRef } from 'react';
import { mulberry32 } from '../lib/srs';

/** Bütün sayfaların arkasındaki durağan gök: uzak yıldızlar, Samanyolu şeridi, belli belirsiz bulutsu */
export function Starfield() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!;
    let drawn = '';
    const draw = () => {
      const w = window.innerWidth;
      // Telefonda adres çubuğu gizlenince yeniden çizilmesin
      const h = Math.max(window.innerHeight, screen.height);
      const key = `${w}`;
      if (key === drawn) return;
      drawn = key;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = w * dpr;
      cv.height = h * dpr;
      cv.style.height = `${h}px`;
      const g = cv.getContext('2d')!;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const rnd = mulberry32(1919);
      const cloud = (x: number, y: number, r: number, color: string) => {
        const c = g.createRadialGradient(x, y, 0, x, y, r);
        c.addColorStop(0, color);
        c.addColorStop(1, color.slice(0, 7) + '00');
        g.fillStyle = c;
        g.fillRect(x - r, y - r, r * 2, r * 2);
      };
      const m = Math.max(w, h);
      cloud(w * 0.88, h * 0.1, m * 0.5, '#2b2a6e4a');
      cloud(w * 0.05, h * 0.7, m * 0.5, '#4a1c4a3a');
      cloud(w * 0.7, h * 0.95, m * 0.42, '#12405a38');
      const n = Math.round((w * h) / 2600);
      for (let i = 0; i < n; i++) {
        const band = rnd() < 0.55;
        const x = rnd() * w;
        let y = rnd() * h;
        if (band) {
          // Samanyolu: köşeden köşeye, kenarları seyrelen şerit
          const mid = h * (0.92 - (x / w) * 0.78);
          y = mid + (rnd() + rnd() + rnd() - 1.5) * h * 0.24;
        }
        const big = rnd() < 0.035;
        g.globalAlpha = big ? 0.75 : 0.1 + rnd() * (band ? 0.32 : 0.45);
        g.fillStyle = ['#ffffff', '#cfdcff', '#ffe3c2'][Math.floor(rnd() * 3)];
        g.beginPath();
        g.arc(x, y, big ? 0.9 + rnd() * 0.5 : 0.35 + rnd() * 0.45, 0, 7);
        g.fill();
      }
      g.globalAlpha = 1;
    };
    draw();
    window.addEventListener('resize', draw);
    return () => window.removeEventListener('resize', draw);
  }, []);
  return <canvas ref={ref} className="starfield" aria-hidden />;
}
