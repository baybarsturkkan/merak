import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { DOMAIN_LABELS, type Domain } from '../lib/schema';
import type { CardState } from '../lib/state';
import { isDue, recallNow, type FSRS } from '../lib/srs';
import {
  crowding,
  orbitLayout,
  project,
  recallRadius,
  RING,
  SECTOR,
  SKY_ORDER,
  starRadius,
  type Camera,
  type Orbit,
  type Projected,
} from '../lib/orbit';
import { createBlackHole, SHADOW, type BlackHole } from './blackhole';
import { useReducedMotion } from './media';

/** Alanların yıldız renkleri: siyah zeminde okunacak kadar açık, her görünümde aynı */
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

/** Bir turu yaklaşık dokuz dakikada tamamlar: durağan görünmez, göz yormaz */
const SPIN = (Math.PI * 2) / 540_000;
const OUT_MAX = 8;
/** Karadelik tuvalinin kenarı: diskin yarıçapının kaç katı (ışıma da sığsın) */
const HOLE_BOX = 3.4;
/** Yazıya bu kadar piksel kala yıldızlar kısılmaya başlar */
const VEIL = 26;

/** Alan adının denenecek yerleri: önce dışarıda ve ortada, yer yoksa az yana, sonra az içeri [halka, dilim kayması] */
const NAME_SPOTS: ReadonlyArray<readonly [number, number]> = Array.from({ length: 10 }, (_, k) => RING.names - k * 0.03).flatMap(
  (ring) => [0, 0.2, -0.2, 0.4, -0.4].map((turn) => [ring, turn] as const),
);

interface Star {
  id: string;
  color: string;
  orbit: Orbit;
  learned: boolean;
  /** Hedef yarıçap ve parlaklık; çizim oraya doğru kayar */
  radius: number;
  glow: number;
  size: number;
  mature: boolean;
  due: boolean;
}

/** Sol, üst, sağ, alt (sahnenin ortasına göre, piksel) */
type Box = [number, number, number, number];

interface Geometry {
  w: number;
  h: number;
  R: number;
  rs: number;
  flat: number;
  /** Diskin dış kenarı (rs) */
  out: number;
  /** Karadeliğin gökada yarıçapına oranı */
  core: number;
  small: boolean;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Hatırlama olasılığı → parlaklık: %90 parlak, %55 yarı sönük, %20 neredeyse görünmez */
export function glowOf(recall: number): number {
  return clamp((recall - 0.1) / 0.9, 0, 1) ** 1.5;
}

/** Sahne geniş ekranda yatık, telefonda dikçe durur; ikisinde de ekranı doldurur */
function geometry(w: number, h: number): Geometry {
  const small = w < 620;
  const rx = w / 2 / (small ? 1.12 : 1.16);
  const ry = h / 2 / (small ? 1.17 : 1.2);
  const flat = clamp(ry / rx, 0.34, small ? 0.66 : 0.47);
  const R = Math.min(rx, ry / flat);
  const shadow = clamp(R * 0.155, small ? 42 : 58, 92);
  const rs = shadow / SHADOW;
  return { w, h, R, rs, flat, out: clamp((R * (small ? 0.6 : 0.47)) / rs, 4.6, OUT_MAX), core: shadow / R, small };
}

function sprite(color: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 96;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(48, 48, 0, 48, 48, 48);
  grad.addColorStop(0, color);
  grad.addColorStop(0.14, color + 'a8');
  grad.addColorStop(0.42, color + '2c');
  grad.addColorStop(1, color + '00');
  g.fillStyle = grad;
  g.fillRect(0, 0, 96, 96);
  return c;
}

let introPlayed = false;

export function Sky({
  states,
  scheduler,
  at,
  selected,
  spotlight,
  from,
  onSelect,
  children,
}: {
  states: readonly CardState[];
  scheduler: FSRS;
  /** Gökyüzünün gösterildiği an: bugün ya da ileri bir tarih */
  at: Date;
  selected: string | null;
  /** Oturum sonunda: az önce çalışılan yıldızlar halka halka parlar */
  spotlight?: ReadonlySet<string>;
  /** Oturum sonunda: yıldızların kalktığı yer (oturumdan önceki hatırlama olasılığı) */
  from?: ReadonlyMap<string, number>;
  onSelect: (id: string | null) => void;
  /** Karadeliğin gölgesindeki düğme */
  children?: ReactNode;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const holeCanvas = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null);
  const [fontsReady, setFontsReady] = useState(false);
  const reduced = useReducedMotion();
  const target = Number(scheduler.parameters.request_retention);

  const geo = useMemo(() => (box.w && box.h ? geometry(box.w, box.h) : null), [box]);
  const core = geo?.core ?? 0.16;
  const cards = useMemo(() => states.map((s) => s.card), [states]);
  const layout = useMemo(() => orbitLayout(cards), [cards]);
  const sprites = useMemo(() => new Map(Object.values(SKY_COLORS).map((c) => [c, sprite(c)])), []);

  const stars = useMemo<Star[]>(
    () =>
      states
        .filter((s) => !s.suspended && layout.has(s.card.id))
        .map((s) => {
          const recall = recallNow(s, scheduler, at);
          const due = isDue(s, at);
          const orbit = layout.get(s.card.id)!;
          return {
            id: s.card.id,
            color: SKY_COLORS[s.card.domain],
            orbit,
            learned: !s.isNew,
            radius: s.isNew
              ? RING.dust[0] + ((orbit.spread + 1) / 2) * (RING.dust[1] - RING.dust[0])
              : starRadius(recall, due, orbit.spread, target, core),
            glow: glowOf(recall),
            size: s.isNew ? 0 : clamp(Math.log1p(s.fsrs.stability) / Math.log1p(180), 0, 1),
            mature: s.fsrs.stability >= 21,
            due,
          };
        }),
    [states, layout, scheduler, at, target, core],
  );

  // Çizim durumu React dışında: her karede yeniden render olmasın
  const spin = useRef(-Math.PI / 2 - SECTOR / 2);
  const push = useRef(0);
  const tilt = useRef(0);
  const live = useRef(new Map<string, { r: number; g: number }>());
  const placed = useRef(new Map<string, Projected>());
  const intro = useRef({ p: introPlayed && !from ? 1 : 0, start: 0 });
  const dirty = useRef(true);
  /** Sahnenin üstünde duran yazıların kapladığı yerler: alan adları buraya konmaz */
  const keepOut = useRef<Box[]>([]);
  /** Aynı yazıların satır satır yerleri: yıldızlar burada kısılır */
  const lines = useRef<Box[]>([]);
  /** Alan adlarının seçilmiş yeri; yazılar yıldızlar kıpırdadıkça oradan oraya sıçramasın */
  const nameAt = useRef(new Map<Domain, number>());
  const namesReviewed = useRef(0);
  const busy = useRef(false);
  busy.current = !!hover || !!selected;

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const over = [...(el.parentElement?.children ?? [])].filter((x) => x !== el);
    const measure = () => {
      const [w, h] = [el.clientWidth, el.clientHeight];
      setBox((old) => (old.w === w && old.h === h ? old : { w, h }));
      const b = el.getBoundingClientRect();
      const cx = b.left + b.width / 2;
      const cy = b.top + b.height / 2;
      const boxes = (rects: DOMRect[], dx: number, dy: number): Box[] =>
        rects
          .filter((r) => r.width > 0 && r.bottom > b.top && r.top < b.bottom)
          .map((r) => [r.left - cx - dx, r.top - cy - dy, r.right - cx + dx, r.bottom - cy + dy]);
      const blocks = over.flatMap((x) => [...x.children]);
      keepOut.current = boxes(blocks.map((x) => x.getBoundingClientRect()), 22, 16);
      const range = document.createRange();
      lines.current = boxes(
        blocks.flatMap((x) => {
          range.selectNodeContents(x);
          return [...range.getClientRects()];
        }),
        4,
        0,
      );
      dirty.current = true;
    };
    const ro = new ResizeObserver(measure);
    const mo = new MutationObserver(measure);
    ro.observe(el);
    for (const x of over) {
      ro.observe(x);
      mo.observe(x, { childList: true, characterData: true, subtree: true });
    }
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, []);

  useEffect(() => {
    void document.fonts?.load('600 15px "Alegreya Variable"', 'ğĞışŞİöüÇ').then(() => setFontsReady(true));
  }, []);

  /* ---------- Karadelik ---------- */
  const hole = useRef<BlackHole | null>(null);
  const [plainHole, setPlainHole] = useState(false);
  useEffect(() => {
    const cv = holeCanvas.current;
    if (!cv) return;
    hole.current = createBlackHole(cv, OUT_MAX);
    setPlainHole(!hole.current);
    const lost = (e: Event) => {
      e.preventDefault();
      hole.current = null;
      setPlainHole(true);
    };
    cv.addEventListener('webglcontextlost', lost);
    return () => {
      cv.removeEventListener('webglcontextlost', lost);
      // Geliştirme kipinde etki iki kez çalışır; bağlamı bırakmak tuvali kalıcı bozar
      if (!import.meta.env.DEV) hole.current?.dispose();
      hole.current = null;
    };
  }, []);

  useEffect(() => {
    dirty.current = true;
  }, [stars, geo, selected, fontsReady, plainHole]);

  /* ---------- Yıldızlar ---------- */
  useEffect(() => {
    const cv = canvas.current;
    if (!cv || !geo) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(geo.w * dpr);
    cv.height = Math.round(geo.h * dpr);
    const g = cv.getContext('2d')!;
    const { R, rs } = geo;
    const k = clamp(R / 460, 0.72, 1.15);
    const holeSize = Math.ceil(geo.out * rs * HOLE_BOX * dpr);
    const groupOf = (s: (typeof stars)[number]) => `${s.color}${s.due}`;
    const groups = new Map<string, number[]>();
    for (const s of stars) {
      if (!s.learned) continue;
      const list = groups.get(groupOf(s));
      if (list) list.push(s.radius);
      else groups.set(groupOf(s), [s.radius]);
    }
    const crowds = new Map([...groups].map(([key, radii]) => [key, crowding(radii, R, geo.flat)]));
    const camera = (): Camera => ({ flat: clamp(geo.flat + tilt.current, 0.2, 0.94), spin: spin.current, R, rs });

    const ellipse = (cam: Camera, r: number) => {
      g.beginPath();
      for (let i = 0; i <= 120; i++) {
        const p = project(cam, (i / 120) * Math.PI * 2, r);
        if (i) g.lineTo(p.x, p.y);
        else g.moveTo(p.x, p.y);
      }
    };

    /** Yazının arkasından geçen yıldız kısılır, sonra yeniden parlar: yazı hep okunur */
    const hush = (x: number, y: number) => {
      let near = VEIL;
      for (const [left, top, right, bottom] of lines.current) {
        near = Math.min(near, Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom)));
      }
      return 0.1 + (0.9 * near) / VEIL;
    };

    const paint = (time: number, cam: Camera) => {
      const p = intro.current.p;
      const open = 1 - (1 - p) ** 3;
      g.setTransform(dpr, 0, 0, dpr, (geo.w / 2) * dpr, (geo.h / 2) * dpr);
      g.clearRect(-geo.w / 2, -geo.h / 2, geo.w, geo.h);

      if (!hole.current) {
        // Ekran kartı yoksa: sade bir halka
        const glow = g.createRadialGradient(0, 0, rs * SHADOW, 0, 0, rs * SHADOW * 2.4);
        glow.addColorStop(0, 'rgba(255,190,120,0.9)');
        glow.addColorStop(0.18, 'rgba(255,120,50,0.45)');
        glow.addColorStop(1, 'rgba(255,90,30,0)');
        g.fillStyle = glow;
        g.fillRect(-R, -R, R * 2, R * 2);
        g.fillStyle = '#000';
        g.beginPath();
        g.arc(0, 0, rs * SHADOW, 0, 7);
        g.fill();
      }

      // Tekrar çizgisi: içine düşen yıldızın vakti gelmiştir
      g.globalAlpha = 0.5 * open;
      g.strokeStyle = '#ffc680';
      g.lineWidth = 1;
      g.setLineDash([3, 6]);
      ellipse(cam, RING.line);
      g.stroke();
      g.setLineDash([]);
      g.globalAlpha = 0.13 * open;
      g.strokeStyle = '#cfe0ff';
      ellipse(cam, RING.outer + 0.055);
      g.stroke();

      const items = stars
        .map((s) => {
          const c = live.current.get(s.id)!;
          // Açılışta yıldızlar karadeliğin çevresinden sarmal çizerek yerlerine gider
          const r = c.r * (0.25 + 0.75 * open);
          const a = s.orbit.angle - (1 - open) * 1.6;
          return { s, c, r, a, p: project(cam, a, r, s.orbit.lift) };
        })
        .sort((a, b) => b.p.depth - a.p.depth);

      placed.current.clear();
      for (const { s, c, r, a, p: q } of items) {
        placed.current.set(s.id, q);
        const near = clamp(1.05 - q.depth * 0.42, 0.5, 1.4);
        const ease = open * (s.id === selected ? 1 : hush(q.x, q.y));
        if (!s.learned) {
          g.globalAlpha = 0.5 * ease * clamp(near, 0.5, 1);
          g.fillStyle = s.color;
          g.beginPath();
          g.arc(q.x, q.y, 1.35 * k * q.scale, 0, 7);
          g.fill();
          continue;
        }
        const crowd = crowds.get(groupOf(s)) ?? 1;
        // Yörünge izi
        g.strokeStyle = s.color;
        g.lineWidth = 1.1 * q.scale;
        let prev = q;
        for (let i = 1; i <= 6; i++) {
          const t = project(cam, a - i * 0.028 * crowd, r, s.orbit.lift);
          g.globalAlpha = (0.05 + 0.4 * c.g) * (1 - i / 7) * ease;
          g.beginPath();
          g.moveTo(prev.x, prev.y);
          g.lineTo(t.x, t.y);
          g.stroke();
          prev = t;
        }
        const beat = s.due && !reduced ? 0.5 + 0.5 * Math.sin(time / 640 + s.orbit.spread * 9) : 0.6;
        if (s.due) {
          // Düşen yıldızın ışığı karadeliğe doğru uzar
          const inner = project(cam, a + 0.1, Math.max(geo.core * 1.2, r - 0.05 - (1 - c.g) * 0.12), 0);
          const grad = g.createLinearGradient(q.x, q.y, inner.x, inner.y);
          grad.addColorStop(0, '#ff9a6a');
          grad.addColorStop(1, 'rgba(255,90,40,0)');
          g.globalAlpha = (0.45 + 0.3 * beat) * ease;
          g.strokeStyle = grad;
          g.lineWidth = (1.6 + s.size * 1.6) * k * (0.4 + 0.6 * crowd) * q.scale;
          g.lineCap = 'round';
          g.beginPath();
          g.moveTo(q.x, q.y);
          g.lineTo(inner.x, inner.y);
          g.stroke();
        }
        const lum = s.due ? c.g * (0.7 + 0.3 * beat) : c.g;
        const halo = (13 + s.size * 20) * k * crowd * q.scale * (0.55 + lum * 0.7);
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = clamp((0.2 + lum * 0.8) * near, 0, 1) * ease;
        g.drawImage(sprites.get(s.color)!, q.x - halo, q.y - halo, halo * 2, halo * 2);
        g.globalCompositeOperation = 'source-over';
        if (s.mature && lum > 0.2) {
          // Kalıcı bilgi: teleskopta görülen ışık haçı
          g.strokeStyle = '#ffffff';
          g.lineWidth = 0.9;
          g.globalAlpha = lum * (0.3 + 0.3 * crowd) * ease;
          const arm = halo * 0.7;
          g.beginPath();
          g.moveTo(q.x - arm, q.y);
          g.lineTo(q.x + arm, q.y);
          g.moveTo(q.x, q.y - arm);
          g.lineTo(q.x, q.y + arm);
          g.stroke();
        }
        g.globalAlpha = (0.55 + lum * 0.45) * ease;
        g.fillStyle = lum > 0.35 ? '#ffffff' : s.color;
        g.beginPath();
        g.arc(q.x, q.y, (1.9 + s.size * 2.3) * k * (0.7 + 0.3 * crowd) * q.scale, 0, 7);
        g.fill();
        if (spotlight?.has(s.id)) {
          const u = reduced ? 0.35 : (time / 2600 + s.orbit.spread) % 1;
          const v = (u + 1) % 1;
          g.globalAlpha = (1 - v) * 0.8 * ease;
          g.strokeStyle = '#ffffff';
          g.lineWidth = 1.4;
          g.beginPath();
          g.arc(q.x, q.y, (5 + v * 22) * k * q.scale, 0, 7);
          g.stroke();
        }
      }

      // Alan adları: kuşağın dışında, hep yatay; köşelerdeki yazılara rastlamayan, en az yıldız örten yerde
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const taken = keepOut.current.slice();
      const points = [...placed.current.values()];
      const review = reduced || Math.abs(time - namesReviewed.current) > 600;
      if (review) namesReviewed.current = time;
      SKY_ORDER.forEach((d, i) => {
        const spotAt = (n: number) => {
          const [ring, turn] = NAME_SPOTS[n];
          const q = project(cam, (i + 0.5 + turn) * SECTOR, ring);
          const size = (geo.small ? 13.5 : 17 * k) * clamp(q.scale, 0.9, 1.1);
          g.font = `600 ${size}px "Alegreya Variable", serif`;
          const w = g.measureText(DOMAIN_LABELS[d]).width / 2 + 6;
          const edge = w + (geo.small ? 0 : 14);
          const x = clamp(q.x, -geo.w / 2 + edge, geo.w / 2 - edge);
          const y = clamp(q.y, -geo.h / 2 + 12, geo.h / 2 - 12);
          const box: Box = [x - w, y - size * 0.6, x + w, y + size * 0.6];
          if (taken.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) return null;
          const over = points.filter((p) => p.x > box[0] && p.x < box[2] && p.y > box[1] && p.y < box[3]).length;
          return { n, x, y, box, over, font: g.font, depth: q.depth };
        };
        const kept = nameAt.current.get(d);
        let spot = kept === undefined ? null : spotAt(kept);
        if (!spot || (review && spot.over > 1)) {
          let limit = spot ? spot.over - 1 : Infinity;
          for (let n = 0; n < NAME_SPOTS.length && limit > 0; n++) {
            const other = spotAt(n);
            if (!other || other.over >= limit) continue;
            spot = other;
            limit = other.over;
          }
        }
        if (!spot) return;
        nameAt.current.set(d, spot.n);
        taken.push(spot.box);
        g.font = spot.font;
        g.globalAlpha = clamp(0.95 - spot.depth * 0.25, 0.65, 1) * open;
        g.fillStyle = SKY_COLORS[d];
        g.fillText(DOMAIN_LABELS[d], spot.x, spot.y);
      });

      const sel = selected ? placed.current.get(selected) : undefined;
      if (sel) {
        g.globalAlpha = 1;
        g.strokeStyle = '#ffffff';
        g.lineWidth = 1.8;
        g.beginPath();
        g.arc(sel.x, sel.y, 13 * k, 0, 7);
        g.stroke();
      }
      g.globalAlpha = 1;
    };

    for (const s of stars) {
      if (live.current.has(s.id)) continue;
      const old = from?.get(s.id);
      live.current.set(
        s.id,
        old !== undefined && s.learned && !reduced
          ? { r: old > 0 ? recallRadius(old, geo.core, target) : RING.dust[0], g: glowOf(old) }
          : { r: s.radius, g: s.glow },
      );
    }

    let raf = 0;
    let last = 0;
    let visible = true;
    const io = new IntersectionObserver((es) => (visible = es.at(-1)!.isIntersecting));
    io.observe(cv);

    const frame = (time: number) => {
      raf = requestAnimationFrame(frame);
      if (!visible || document.hidden) return;
      // Saniyede ~30 kare: pil dostu, dönüş yine akıcı
      if (time - last < 30 && !drag.current) return;
      const dt = last ? Math.min(80, time - last) : 16;
      last = time;
      let moving = dirty.current;
      dirty.current = false;
      const it = intro.current;
      if (it.p < 1) {
        it.start ||= time;
        it.p = reduced ? 1 : Math.min(1, (time - it.start) / 2000);
        if (it.p >= 1) introPlayed = true;
        moving = true;
      }
      // Oturum sonunda önce eski yer görünsün, sonra yıldızlar yükselsin
      const hold = from && !reduced && time - it.start < 1700;
      const ease = reduced ? 1 : 1 - Math.exp(-dt / (from ? 520 : 240));
      for (const s of stars) {
        const c = live.current.get(s.id)!;
        const dr = s.radius - c.r;
        const dg = s.glow - c.g;
        if (hold || (Math.abs(dr) < 0.0004 && Math.abs(dg) < 0.002)) continue;
        c.r += dr * ease;
        c.g += dg * ease;
        moving = true;
      }
      if (Math.abs(push.current) > 0.000004) {
        spin.current += push.current * dt;
        push.current *= 0.94 ** (dt / 16);
        moving = true;
      }
      if (!reduced) {
        if (!busy.current && !drag.current) spin.current += SPIN * dt;
        moving = true;
      }
      if (!moving && !drag.current) return;
      const cam = camera();
      hole.current?.draw({ size: holeSize, rs: rs * dpr, flat: cam.flat, out: geo.out, time: reduced ? 40 : time / 1000 });
      paint(time, cam);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
    };
  }, [geo, stars, reduced, selected, spotlight, from, sprites, fontsReady, target, plainHole]);

  /** Ekran noktasına en yakın yıldız */
  const pick = useCallback(
    (cx: number, cy: number, reach: number): string | null => {
      const b = canvas.current!.getBoundingClientRect();
      const x = cx - b.left - b.width / 2;
      const y = cy - b.top - b.height / 2;
      let best: string | null = null;
      let d = reach;
      for (const s of stars) {
        const q = placed.current.get(s.id);
        if (!q) continue;
        // Öğrenilen yıldız, yanındaki toz tanesine göre öncelikli
        const dist = Math.hypot(q.x - x, q.y - y) - (s.learned ? 5 : 0);
        if (dist < d) [best, d] = [s.id, dist];
      }
      return best;
    },
    [stars],
  );

  const drag = useRef<{ x: number; y: number; moved: number; time: number } | null>(null);
  const onDown = (e: PointerEvent<HTMLCanvasElement>) => {
    push.current = 0;
    drag.current = { x: e.clientX, y: e.clientY, moved: 0, time: e.timeStamp };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d) {
      if (e.pointerType !== 'mouse') return;
      const id = pick(e.clientX, e.clientY, 13);
      const b = e.currentTarget.getBoundingClientRect();
      setHover(id ? { id, x: e.clientX - b.left, y: e.clientY - b.top } : null);
      return;
    }
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    d.moved += Math.hypot(dx, dy);
    if (d.moved > 6 && geo) {
      // Yakın kenar parmağı izler: aşağı yarıda sağa çekince sağa döner
      const turn = dx / geo.R;
      spin.current += turn;
      if (e.pointerType === 'mouse') tilt.current = clamp(tilt.current + dy / 500, 0.24 - geo.flat, 0.92 - geo.flat);
      push.current = clamp(turn / Math.max(1, e.timeStamp - d.time), -0.004, 0.004);
      dirty.current = true;
      setHover(null);
    }
    d.x = e.clientX;
    d.y = e.clientY;
    d.time = e.timeStamp;
  };
  const onUp = (e: PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (reduced || e.timeStamp - d.time > 90) push.current = 0;
    if (d.moved <= 6) {
      push.current = 0;
      onSelect(pick(e.clientX, e.clientY, 24));
    }
  };

  // Klavye: oklarla öğrenilen yıldızlar arasında, unutulmaya en yakından uzağa doğru gez
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') return onSelect(null);
    const step =
      e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const list = stars.filter((s) => s.learned).sort((a, b) => a.radius - b.radius);
    if (!list.length) return;
    const i = list.findIndex((s) => s.id === selected);
    onSelect(list[(i + step + list.length) % list.length].id);
  };

  const learned = stars.filter((s) => s.learned).length;
  const hovered = hover && states.find((s) => s.card.id === hover.id);
  const shadow = geo ? geo.rs * SHADOW : 0;

  return (
    <div
      className="sky"
      ref={wrap}
      style={
        geo
          ? ({
              '--hole': `${geo.out * geo.rs * HOLE_BOX}px`,
              '--shadow-d': `${shadow * 2}px`,
              // Diskin ön kenarı gölgenin altını örter; yazı kalan siyahlığın ortasına oturur
              '--rise': `${Math.max(0, shadow - 3 * geo.flat * geo.rs) / 2}px`,
            } as CSSProperties)
          : undefined
      }
    >
      <canvas ref={holeCanvas} className="hole" aria-hidden />
      <canvas
        ref={canvas}
        className="stars"
        tabIndex={0}
        role="application"
        aria-label={`Bilgi gökyüzü: ${stars.length} yıldızdan ${learned} tanesi doğdu, ${stars.filter((s) => s.due).length} tanesi karadeliğe düşüyor. Ok tuşlarıyla yıldızlar arasında gez.`}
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
          {hovered.isNew
            ? 'Henüz doğmadı'
            : stars.find((s) => s.id === hover.id)?.due
              ? 'Adını hatırlıyor musun?'
              : (hovered.card.label ?? hovered.card.question)}
        </span>
      )}
      {children}
    </div>
  );
}
