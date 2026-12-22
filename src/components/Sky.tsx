import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { DOMAIN_LABELS, type Domain } from '../lib/schema';
import type { CardState } from '../lib/state';
import { isDue, recallNow, type FSRS } from '../lib/srs';
import {
  constellation,
  eraRadius,
  ERA_RINGS,
  eraT,
  SECTOR,
  SKY_ORDER,
  SKY_R,
  skyLayout,
  yearText,
  type StarPos,
} from '../lib/atlas';
import { addDays, localDateKey } from '../lib/dates';
import { useDark, useReducedMotion } from './media';

/** Tabaktaki alan renkleri: kobalt sırın üstünde okunacak kadar açık, iki temada da aynı */
export const SKY_COLORS: Record<Domain, string> = {
  tarih: '#ff9b7a',
  'siyaset-toplum': '#ff8798',
  ekonomi: '#ecd873',
  felsefe: '#dbe4ff',
  edebiyat: '#c5abff',
  sanat: '#ff9bd0',
  'muzik-sinema': '#ffbe6e',
  cografya: '#6fdfea',
  bilim: '#6fe3ae',
  teknoloji: '#8fc1ff',
};

const PLATE = {
  light: {
    glaze: ['#2f66d6', '#1c4bb4', '#0f2f82'],
    rim: '#fbfdfe',
    rimLine: '#1c4bb4',
    idle: 'rgba(28,75,180,0.28)',
    active: '#d5412a',
    leaf: '#13907f',
  },
  dark: {
    glaze: ['#2450b4', '#173a90', '#0d2463'],
    rim: '#122a63',
    rimLine: '#57d3d3',
    idle: 'rgba(174,205,255,0.3)',
    active: '#ff8b70',
    leaf: '#57d3d3',
  },
};

interface Star {
  id: string;
  color: string;
  pos: StarPos;
  /** Merkezden dışa doğuş sırası (açılış canlandırması) */
  birth: number;
  learned: boolean;
  /** 0–1: şu an hatırlama olasılığından türetilen parlaklık */
  glow: number;
  /** 0–1: bilginin kalıcılığı */
  size: number;
  mature: boolean;
  fading: boolean;
}

let introPlayed = false;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** Hatırlama olasılığı → parlaklık: %90 parlak, %55 yarı sönük, %20 neredeyse görünmez */
export function glowOf(recall: number): number {
  return clamp01((recall - 0.1) / 0.9) ** 1.5;
}

function sprite(color: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 96;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(48, 48, 0, 48, 48, 48);
  grad.addColorStop(0, color);
  grad.addColorStop(0.18, color + 'b0');
  grad.addColorStop(0.45, color + '38');
  grad.addColorStop(1, color + '00');
  g.fillStyle = grad;
  g.fillRect(0, 0, 96, 96);
  return c;
}

/** Yazıyı yay boyunca harf harf dizer; tabağın alt yarısında ters dönmesin diye yön değiştirir */
function arcText(g: CanvasRenderingContext2D, text: string, r: number, mid: number, spacing: number) {
  const chars = [...text];
  const widths = chars.map((ch) => g.measureText(ch).width + spacing);
  const total = widths.reduce((a, b) => a + b, 0) - spacing;
  const flip = Math.sin(mid) > 0.12;
  let a = flip ? mid + total / 2 / r : mid - total / 2 / r;
  chars.forEach((ch, i) => {
    const half = (widths[i] - spacing) / 2 / r;
    a += flip ? -half : half;
    g.save();
    g.translate(Math.cos(a) * r, Math.sin(a) * r);
    g.rotate(flip ? a - Math.PI / 2 : a + Math.PI / 2);
    g.fillText(ch, 0, 0);
    g.restore();
    const rest = widths[i] / r - half;
    a += flip ? -rest : rest;
  });
}

export function Sky({
  states,
  scheduler,
  now,
  at,
  activity,
  selected,
  spotlight,
  onSelect,
  children,
}: {
  states: readonly CardState[];
  scheduler: FSRS;
  now: Date;
  /** Gökyüzünün gösterildiği an: bugün ya da ileri bir tarih */
  at: Date;
  /** Yerel gün → o günkü tekrar sayısı (tabağın kenarı) */
  activity: Map<string, number>;
  selected: string | null;
  /** Oturum sonunda: az önce çalışılan yıldızlar halka halka parlar */
  spotlight?: ReadonlySet<string>;
  onSelect: (id: string | null) => void;
  /** Ortadaki düğme */
  children?: ReactNode;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState(0);
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null);
  const [fontsReady, setFontsReady] = useState(false);
  const dark = useDark();
  const reduced = useReducedMotion();

  const cards = useMemo(() => states.map((s) => s.card), [states]);
  const layout = useMemo(() => skyLayout(cards), [cards]);
  const sprites = useMemo(() => new Map(Object.values(SKY_COLORS).map((c) => [c, sprite(c)])), []);

  const stars = useMemo<Star[]>(
    () =>
      states
        .filter((s) => !s.suspended && layout.has(s.card.id))
        .map((s) => {
          const recall = recallNow(s, scheduler, at);
          return {
            id: s.card.id,
            color: SKY_COLORS[s.card.domain],
            pos: layout.get(s.card.id)!,
            birth: s.card.when ? eraT(s.card.when.from) : 1,
            learned: !s.isNew,
            glow: glowOf(recall),
            size: s.isNew ? 0 : clamp01(Math.log1p(s.fsrs.stability) / Math.log1p(180)),
            mature: s.fsrs.stability >= 21,
            fading: at > now ? recall < 0.7 && !s.isNew : isDue(s, now),
          };
        }),
    [states, layout, scheduler, at, now],
  );

  const lines = useMemo(
    () =>
      SKY_ORDER.flatMap((d) =>
        constellation(
          states.filter((s) => s.card.domain === d && !s.isNew && !s.suspended).map((s) => s.card.id),
          layout,
        ).map(([a, b]) => ({ a: layout.get(a)!, b: layout.get(b)!, color: SKY_COLORS[d] })),
      ),
    [states, layout],
  );

  /** Son 365 günün etkinliği, bugün en üstte */
  const year = useMemo(() => {
    const out: number[] = [];
    for (let i = 364; i >= 0; i--) out.push(activity.get(localDateKey(addDays(now, -i))) ?? 0);
    return out;
  }, [activity, localDateKey(now)]);

  // Çizim durumu React dışında: sürüklerken yeniden render olmasın
  const rot = useRef(-Math.PI / 2 - SECTOR / 2);
  const spin = useRef(0);
  const intro = useRef(introPlayed && !spotlight ? 1 : 0);
  const introStart = useRef(0);
  const dirty = useRef(true);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize(Math.round(el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    void Promise.all([
      document.fonts?.load('600 14px "Alegreya Variable"', 'ğĞışŞİöüÇ'),
      document.fonts?.load('500 11px "Hanken Grotesk Variable"'),
    ]).then(() => setFontsReady(true));
  }, []);

  useEffect(() => {
    dirty.current = true;
  }, [stars, lines, year, size, dark, selected, fontsReady]);

  useEffect(() => {
    const cv = canvas.current;
    if (!cv || !size) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = cv.height = Math.round(size * dpr);
    const g = cv.getContext('2d')!;
    const base = document.createElement('canvas');
    base.width = base.height = cv.width;
    const b = base.getContext('2d')!;
    const R = size / 2 - 1;
    const k = Math.max(0.72, Math.min(1.15, R / 300));
    const pal = dark ? PLATE.dark : PLATE.light;
    dirty.current = true;

    const plate = document.createElement('canvas');
    plate.width = plate.height = cv.width;
    drawPlate(plate.getContext('2d')!, dpr, size, R, pal, year);

    const drawStar = (c: CanvasRenderingContext2D, s: Star, glow: number, scale: number) => {
      const x = s.pos.x * R;
      const y = s.pos.y * R;
      if (!s.learned) {
        c.globalAlpha = 0.62 * scale;
        c.strokeStyle = s.color;
        c.lineWidth = 1;
        c.beginPath();
        c.arc(x, y, 2.1 * k, 0, 7);
        c.stroke();
        return;
      }
      const core = (2 + s.size * 2.6) * k * (0.75 + glow * 0.35) * scale;
      const halo = (12 + s.size * 20) * k * (0.45 + glow * 0.75) * scale;
      c.globalAlpha = 0.12 + glow * 0.88;
      c.drawImage(sprites.get(s.color)!, x - halo, y - halo, halo * 2, halo * 2);
      if (s.mature && glow > 0.2) {
        c.strokeStyle = '#ffffff';
        c.lineWidth = 0.9;
        c.globalAlpha = glow * 0.75;
        const arm = halo * 0.72;
        c.beginPath();
        c.moveTo(x - arm, y);
        c.lineTo(x + arm, y);
        c.moveTo(x, y - arm);
        c.lineTo(x, y + arm);
        c.stroke();
      }
      c.globalAlpha = 0.4 + glow * 0.6;
      c.fillStyle = glow > 0.35 ? '#ffffff' : s.color;
      c.beginPath();
      c.arc(x, y, core, 0, 7);
      c.fill();
    };

    const drawBase = () => {
      b.setTransform(1, 0, 0, 1, 0, 0);
      b.clearRect(0, 0, base.width, base.height);
      b.drawImage(plate, 0, 0);
      b.setTransform(dpr, 0, 0, dpr, (size / 2) * dpr, (size / 2) * dpr);
      const t = rot.current;
      const p = intro.current;

      b.save();
      b.rotate(t);
      // Dilimler
      b.strokeStyle = 'rgba(190,220,255,0.16)';
      b.lineWidth = 1;
      for (let i = 0; i < SKY_ORDER.length; i++) {
        const a = i * SECTOR;
        b.beginPath();
        b.moveTo(Math.cos(a) * SKY_R.hub * R, Math.sin(a) * SKY_R.hub * R);
        b.lineTo(Math.cos(a) * SKY_R.timeless * R, Math.sin(a) * SKY_R.timeless * R);
        b.stroke();
        cintemani(b, Math.cos(a) * SKY_R.names * R, Math.sin(a) * SKY_R.names * R, a, k);
      }
      // Çağ halkaları
      for (const y of ERA_RINGS) {
        b.strokeStyle = 'rgba(190,220,255,0.2)';
        b.setLineDash([1.5, 4.5]);
        b.beginPath();
        b.arc(0, 0, eraRadius(y) * R, 0, 7);
        b.stroke();
      }
      b.setLineDash([]);
      b.strokeStyle = 'rgba(190,220,255,0.28)';
      b.beginPath();
      b.arc(0, 0, (SKY_R.outer + SKY_R.timeless) * 0.5 * R, 0, 7);
      b.stroke();
      // Takımyıldızlar
      b.lineWidth = 1.1;
      for (const l of lines) {
        b.globalAlpha = 0.42 * p;
        b.strokeStyle = l.color;
        b.beginPath();
        b.moveTo(l.a.x * R, l.a.y * R);
        b.lineTo(l.b.x * R, l.b.y * R);
        b.stroke();
      }
      for (const s of stars) {
        const grown = clamp01((p * 1.35 - s.birth) / 0.3);
        if (grown > 0 && (!s.fading || reduced)) drawStar(b, s, s.glow, grown);
      }
      b.restore();
      b.globalAlpha = 1;

      // Çağ adları: dilim sınırında, hep yatay
      b.textAlign = 'center';
      b.textBaseline = 'middle';
      b.font = `500 ${Math.max(9.5, 11 * k)}px "Hanken Grotesk Variable", sans-serif`;
      // Küçük tabakta yazılar çakışmasın: önce önemli yıllar, sığmayan yazılmaz
      const boxes: Array<[number, number, number]> = [];
      for (const y of [1500, 1950, -500, 1800, 1900, 500]) {
        const r = eraRadius(y) * R;
        const x = Math.cos(t) * r;
        const yy = Math.sin(t) * r;
        const label = yearText(y);
        const w = b.measureText(label).width + 8;
        if (boxes.some(([bx, by, bw]) => Math.abs(bx - x) < (bw + w) / 2 && Math.abs(by - yy) < 15 * k + 5)) continue;
        boxes.push([x, yy, w]);
        b.fillStyle = 'rgba(16,46,122,0.82)';
        b.beginPath();
        b.roundRect(x - w / 2, yy - 7.5 * k - 1, w, 15 * k + 2, 5);
        b.fill();
        b.fillStyle = 'rgba(214,230,255,0.86)';
        b.fillText(label, x, yy + 0.5);
      }
      // Alan adları
      b.font = `600 ${Math.max(11.5, 17 * k)}px "Alegreya Variable", serif`;
      SKY_ORDER.forEach((d, i) => {
        b.fillStyle = SKY_COLORS[d];
        arcText(b, DOMAIN_LABELS[d], SKY_R.names * R, t + (i + 0.5) * SECTOR, 0.6 * k);
      });
    };

    let raf = 0;
    let last = 0;
    let visible = true;
    const fading = stars.filter((s) => s.fading);
    const lit = spotlight ? stars.filter((s) => spotlight.has(s.id)) : [];
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
    io.observe(cv);

    const frame = (time: number) => {
      raf = requestAnimationFrame(frame);
      if (!visible || document.hidden) return;
      const dt = last ? Math.min(64, time - last) : 16;
      const animating = intro.current < 1 || Math.abs(spin.current) > 0.00002 || dirty.current;
      // Boştayken saniyede ~20 kare yeter
      if (!animating && time - last < 48) return;
      last = time;
      if (intro.current < 1) {
        // Saate bağlı: kareler seyrek gelse de iki saniyede biter
        const p0 = intro.current;
        introStart.current ||= time;
        intro.current = reduced ? 1 : Math.min(1, (time - introStart.current) / 1900);
        if (!reduced) rot.current += (intro.current - p0) * 0.55 * (1 - p0) * 2;
        if (intro.current >= 1) introPlayed = true;
        dirty.current = true;
      }
      if (Math.abs(spin.current) > 0.00002) {
        rot.current += spin.current * dt;
        spin.current *= 0.94 ** (dt / 16);
        dirty.current = true;
      }
      const redraw = dirty.current;
      if (redraw) {
        drawBase();
        dirty.current = false;
      }
      if (!redraw && (reduced || fading.length + lit.length === 0)) return;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
      g.clearRect(0, 0, cv.width, cv.height);
      g.drawImage(base, 0, 0);
      g.setTransform(dpr, 0, 0, dpr, (size / 2) * dpr, (size / 2) * dpr);
      g.rotate(rot.current);
      if (!reduced) {
        for (let i = 0; i < fading.length; i++) {
          const s = fading[i];
          const grown = clamp01((intro.current * 1.35 - s.birth) / 0.3);
          if (grown <= 0) continue;
          // Sönen yıldız düzensizce titrer
          const f = 0.5 + 0.5 * Math.sin(time / 420 + i * 2.4) * Math.sin(time / 1130 + i);
          drawStar(g, s, s.glow * (0.35 + 0.75 * f), grown);
          g.globalAlpha = (0.35 + 0.4 * f) * grown;
          g.strokeStyle = '#ff9d84';
          g.lineWidth = 1.2;
          g.beginPath();
          g.arc(s.pos.x * R, s.pos.y * R, (7.5 + s.size * 5) * k, 0, 7);
          g.stroke();
        }
      }
      lit.forEach((s, i) => {
        const u = reduced ? 0.35 : (time / 2600 + i * 0.137) % 1;
        g.globalAlpha = (1 - u) * 0.9 * intro.current;
        g.strokeStyle = '#ffffff';
        g.lineWidth = 1.6;
        g.beginPath();
        g.arc(s.pos.x * R, s.pos.y * R, (6 + u * 26) * k, 0, 7);
        g.stroke();
      });
      const sel = selected ? layout.get(selected) : undefined;
      if (sel) {
        g.globalAlpha = 1;
        g.strokeStyle = '#ffffff';
        g.lineWidth = 2;
        g.beginPath();
        g.arc(sel.x * R, sel.y * R, 14 * k, 0, 7);
        g.stroke();
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
    };
  }, [size, stars, lines, year, dark, reduced, selected, spotlight, layout, sprites, fontsReady]);

  /** Ekran noktasına en yakın yıldız */
  const pick = useCallback(
    (cx: number, cy: number, reach: number): string | null => {
      const box = canvas.current!.getBoundingClientRect();
      const x = cx - box.left - box.width / 2;
      const y = cy - box.top - box.height / 2;
      const c = Math.cos(-rot.current);
      const s = Math.sin(-rot.current);
      const R = box.width / 2 - 1;
      const px = (x * c - y * s) / R;
      const py = (x * s + y * c) / R;
      let best: string | null = null;
      let d = reach / R;
      for (const st of stars) {
        const dist = Math.hypot(st.pos.x - px, st.pos.y - py) - (st.learned ? 4 / R : 0);
        if (dist < d) [best, d] = [st.id, dist];
      }
      return best;
    },
    [stars],
  );

  const drag = useRef<{ angle: number; moved: number; time: number } | null>(null);
  const angleAt = (e: PointerEvent) => {
    const box = canvas.current!.getBoundingClientRect();
    return Math.atan2(e.clientY - box.top - box.height / 2, e.clientX - box.left - box.width / 2);
  };

  const onDown = (e: PointerEvent<HTMLCanvasElement>) => {
    spin.current = 0;
    drag.current = { angle: angleAt(e), moved: 0, time: e.timeStamp };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d) {
      if (e.pointerType !== 'mouse') return;
      const id = pick(e.clientX, e.clientY, 14);
      const box = e.currentTarget.getBoundingClientRect();
      setHover(id ? { id, x: e.clientX - box.left, y: e.clientY - box.top } : null);
      return;
    }
    let da = angleAt(e) - d.angle;
    if (da > Math.PI) da -= Math.PI * 2;
    if (da < -Math.PI) da += Math.PI * 2;
    d.moved += Math.abs(da);
    if (d.moved > 0.03) {
      rot.current += da;
      dirty.current = true;
      const dt = Math.max(1, e.timeStamp - d.time);
      spin.current = Math.max(-0.006, Math.min(0.006, da / dt));
      setHover(null);
    }
    d.angle += da;
    d.time = e.timeStamp;
  };
  const onUp = (e: PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (reduced || e.timeStamp - d.time > 90) spin.current = 0;
    if (d.moved <= 0.03) {
      spin.current = 0;
      onSelect(pick(e.clientX, e.clientY, 24));
    }
  };

  // Klavye: oklarla öğrenilen yıldızlar arasında gez
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') return onSelect(null);
    const step =
      e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const list = stars.filter((s) => s.learned).sort((a, b) => a.pos.angle - b.pos.angle);
    if (!list.length) return;
    const i = list.findIndex((s) => s.id === selected);
    onSelect(list[(i + step + list.length) % list.length].id);
  };

  const learned = stars.filter((s) => s.learned).length;
  const hovered = hover && states.find((s) => s.card.id === hover.id);

  return (
    <div className="sky" ref={wrap}>
      <canvas
        ref={canvas}
        tabIndex={0}
        role="application"
        aria-label={`Bilgi gökyüzü: ${stars.length} yıldızdan ${learned} tanesi yanıyor, ${stars.filter((s) => s.fading).length} tanesi sönüyor. Ok tuşlarıyla yıldızlar arasında gez.`}
        style={{ cursor: hover ? 'pointer' : 'grab' }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => (drag.current = null)}
        onPointerLeave={() => setHover(null)}
        onKeyDown={onKey}
      />
      {hovered && (
        <span className="sky-tip" style={{ left: hover.x, top: hover.y }}>
          {hovered.isNew ? 'Henüz yanmadı' : (hovered.card.label ?? hovered.card.answer)}
        </span>
      )}
      {children}
    </div>
  );
}

/** Çintemani: İznik çinilerindeki üç benek */
function cintemani(g: CanvasRenderingContext2D, x: number, y: number, a: number, k: number) {
  g.save();
  g.translate(x, y);
  g.rotate(a + Math.PI / 2);
  const r = 2.1 * k;
  const dots: Array<[number, number, string]> = [
    [0, -r * 1.25, '#ff8b70'],
    [-r * 1.35, r * 1.05, '#8fe9e2'],
    [r * 1.35, r * 1.05, '#8fe9e2'],
  ];
  for (const [dx, dy, c] of dots) {
    g.fillStyle = c;
    g.beginPath();
    g.arc(dx, dy, r, 0, 7);
    g.fill();
  }
  g.restore();
}

/** Sabit katman: dilimli kenar, yılın günleri ve kobalt sır */
function drawPlate(
  g: CanvasRenderingContext2D,
  dpr: number,
  size: number,
  R: number,
  pal: (typeof PLATE)['light'],
  year: number[],
) {
  g.setTransform(dpr, 0, 0, dpr, (size / 2) * dpr, (size / 2) * dpr);
  // Dilimli (yapraklı) kenar
  const lobes = 40;
  g.beginPath();
  for (let i = 0; i <= 720; i++) {
    const a = (i / 720) * Math.PI * 2;
    const r = R * (0.982 + 0.018 * Math.abs(Math.sin((a * lobes) / 2)));
    g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  g.closePath();
  g.fillStyle = pal.rim;
  g.fill();
  g.strokeStyle = pal.rimLine;
  g.lineWidth = 1.4;
  g.stroke();

  // Yılın günleri: saat yönünde, bugün tepede
  const n = year.length;
  const max = Math.max(8, ...year);
  const inner = SKY_R.rim * R + 2;
  const band = R * 0.982 - inner - 2;
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + ((i + 1 - n) / (n + 4)) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    if (year[i] > 0) {
      const h = band * (0.55 + 0.45 * Math.min(1, year[i] / max));
      g.strokeStyle = pal.active;
      g.lineWidth = Math.max(2.4, R * 0.0105);
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(c * (inner + 1), s * (inner + 1));
      g.lineTo(c * (inner + h), s * (inner + h));
      g.stroke();
    } else {
      g.fillStyle = pal.idle;
      g.beginPath();
      g.arc(c * (inner + band / 2), s * (inner + band / 2), Math.max(0.55, R * 0.0026), 0, 7);
      g.fill();
    }
  }

  // Kobalt sır
  const r = SKY_R.rim * R;
  const grad = g.createRadialGradient(0, 0, r * 0.1, 0, 0, r);
  grad.addColorStop(0, pal.glaze[0]);
  grad.addColorStop(0.55, pal.glaze[1]);
  grad.addColorStop(1, pal.glaze[2]);
  g.fillStyle = grad;
  g.beginPath();
  g.arc(0, 0, r, 0, 7);
  g.fill();
  g.strokeStyle = pal.leaf;
  g.lineWidth = 2;
  g.stroke();

  // Uzak yıldız tozu: yerleri sabit, bilgi taşımaz
  let h = 7;
  const rnd = () => (h = (h * 16807) % 2147483647) / 2147483647;
  g.fillStyle = '#ffffff';
  for (let i = 0; i < 260; i++) {
    const rr = r * Math.sqrt(rnd()) * 0.99;
    const a = rnd() * Math.PI * 2;
    g.globalAlpha = 0.05 + rnd() * 0.16;
    g.fillRect(Math.cos(a) * rr, Math.sin(a) * rr, 1, 1);
  }
  g.globalAlpha = 1;
}
