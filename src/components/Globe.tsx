import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { geoDistance, geoGraticule10, geoInterpolate, geoOrthographic, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import land110 from 'world-atlas/land-110m.json';
import { SKY_COLORS } from './Sky';
import { useReducedMotion } from './media';
import type { Domain } from '../lib/schema';
import { facing, makeLoop, toVectors, traceLine, traceLoop, type Loop } from '../lib/sphere';

export interface GlobePoint {
  id: string;
  lat: number;
  lon: number;
  domain: Domain;
  learned: boolean;
  /** 0–1: ne kadar öne çıksın */
  strength: number;
}

export interface GlobeMark {
  lat: number;
  lon: number;
  color: string;
  label?: string;
}

type Topo = Topology<{ land: GeometryCollection }>;

/** Bütün kıyılar, göller dahil: her biri kapalı bir çizgi */
const coasts = (t: unknown): Loop[] =>
  feature(t as Topo, (t as Topo).objects.land).features.flatMap(({ geometry: g }) =>
    (g.type === 'MultiPolygon' ? g.coordinates.flat() : g.type === 'Polygon' ? g.coordinates : []).map(makeLoop),
  );

const coarse = coasts(land110);
let fine: Loop[] | null = null;
let fineLoad: Promise<void> | null = null;

/** Ayrıntılı kıyılar ayrı iner; gelmezse (çevrimdışı) kaba kıyılarla devam edilir */
function loadFine(): Promise<void> {
  fineLoad ??= import('world-atlas/land-50m.json').then(
    (m) => {
      fine = coasts(m.default);
    },
    () => {
      fineLoad = null;
    },
  );
  return fineLoad;
}

const DEG = 180 / Math.PI;
const graticule = geoGraticule10().coordinates.map(toVectors);
const MIN_ZOOM = 1;
const MAX_ZOOM = 7;
/** Kürenin çevresinde atmosfer ışıması için bırakılan pay */
const RIM = 20;

const halos = new Map<string, HTMLCanvasElement>();
/** Yanan ışık (30 × 30) bir kez çizilir, sonra damga gibi basılır */
function light(color: string): HTMLCanvasElement {
  const ready = halos.get(color);
  if (ready) return ready;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 60;
  const g = cv.getContext('2d')!;
  const halo = g.createRadialGradient(30, 30, 0, 30, 30, 30);
  halo.addColorStop(0, color);
  halo.addColorStop(0.35, color + '88');
  halo.addColorStop(1, color + '00');
  g.fillStyle = halo;
  g.fillRect(0, 0, 60, 60);
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.arc(30, 30, 7.2, 0, 7);
  g.fill();
  halos.set(color, cv);
  return cv;
}

const degrees = (v: number, plus: string, minus: string) => `${Math.abs(Math.round(v))}° ${v >= 0 ? plus : minus}`;

export function Globe({
  points = [],
  marks = [],
  arc = false,
  selected = null,
  label,
  focus,
  onSelect,
  onPick,
  spin = false,
  ariaLabel,
}: {
  points?: readonly GlobePoint[];
  marks?: readonly GlobeMark[];
  /** İlk iki işareti büyük daireyle birleştir */
  arc?: boolean;
  selected?: string | null;
  /** Seçili noktanın yanına yazılacak yer adı */
  label?: string;
  /** Değişince küre buraya döner */
  focus?: { lat: number; lon: number; zoom?: number } | null;
  onSelect?: (id: string | null) => void;
  onPick?: (lat: number, lon: number) => void;
  /** Dokunulana kadar yavaşça dönsün */
  spin?: boolean;
  ariaLabel: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(0);
  const [, setFineReady] = useState(!!fine);
  const reduced = useReducedMotion();

  const view = useRef({ lon: 28, lat: 32, zoom: 1 });
  const fly = useRef<{
    from: [number, number];
    to: [number, number];
    z0: number;
    z1: number;
    t0: number;
    ms: number;
  } | null>(null);
  const idle = useRef(spin);
  const dirty = useRef(true);
  /** Tuşla çevirirken ve yakınlaştırırken bu ana kadar kaba kıyı çizilir */
  const busyUntil = useRef(0);
  /** Klavyeyle gezilirken ortada nişan görünür: Enter orayı seçer */
  const keyed = useRef(false);
  const [spoken, setSpoken] = useState('');
  const proj = useMemo(() => geoOrthographic().clipAngle(90).precision(0.3), []);

  /** Değişmeyen zemin ve gölge bir kez çizilir */
  const layers = useMemo(() => {
    if (!size) return null;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const c = size / 2;
    const R = c - RIM;
    const layer = (paint: (g: CanvasRenderingContext2D) => void) => {
      const cv = document.createElement('canvas');
      cv.width = cv.height = Math.round(size * dpr);
      const g = cv.getContext('2d')!;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      paint(g);
      return cv;
    };
    const disc = (g: CanvasRenderingContext2D, fill: CanvasGradient) => {
      g.fillStyle = fill;
      g.beginPath();
      g.arc(c, c, R, 0, 7);
      g.fill();
    };
    const back = layer((g) => {
      // Atmosfer: güneşin geldiği sol üstte daha parlak
      const air = g.createRadialGradient(c - 3, c - 4, R * 0.97, c, c, R + RIM);
      air.addColorStop(0, 'rgba(140,190,255,0.75)');
      air.addColorStop(0.3, 'rgba(105,155,255,0.28)');
      air.addColorStop(1, 'rgba(90,130,255,0)');
      g.fillStyle = air;
      g.fillRect(0, 0, size, size);
      const sea = g.createRadialGradient(c - R * 0.35, c - R * 0.4, R * 0.1, c, c, R * 1.05);
      sea.addColorStop(0, '#1f3a78');
      sea.addColorStop(0.55, '#101c45');
      sea.addColorStop(1, '#070a1c');
      disc(g, sea);
    });
    const shade = layer((g) => {
      const dark = g.createRadialGradient(c - R * 0.3, c - R * 0.35, R * 0.35, c, c, R);
      dark.addColorStop(0, 'rgba(4,6,18,0)');
      dark.addColorStop(0.75, 'rgba(4,6,18,0.2)');
      dark.addColorStop(1, 'rgba(4,6,18,0.72)');
      disc(g, dark);
    });
    return { dpr, back, shade };
  }, [size]);

  /** Aynı şehirdeki noktalar üst üste binmesin: ayçiçeği dizilimi. Yanan ışıklar sonda, üstte çizilir */
  const spread = useMemo(() => {
    const seen = new Map<string, number>();
    const placed = points.map((p) => {
      const key = `${Math.round(p.lat)}|${Math.round(p.lon)}`;
      const i = seen.get(key) ?? 0;
      seen.set(key, i + 1);
      const r = i === 0 ? 0 : 8.5 * Math.sqrt(i);
      const a = i * 2.39996;
      return { p, dx: Math.cos(a) * r, dy: Math.sin(a) * r };
    });
    return placed.sort((a, b) => Number(a.p.learned) - Number(b.p.learned));
  }, [points]);

  useEffect(() => {
    const el = wrap.current!;
    const ro = new ResizeObserver(() => setSize(el.clientWidth));
    ro.observe(el);
    void loadFine().then(() => {
      setFineReady(true);
      dirty.current = true;
    });
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    dirty.current = true;
  }, [spread, marks, arc, selected, label, size]);

  const focusKey = focus ? `${focus.lat}|${focus.lon}|${focus.zoom ?? ''}` : '';
  useEffect(() => {
    if (!focus) return;
    idle.current = false;
    const v = view.current;
    const z1 = focus.zoom ?? v.zoom;
    if (reduced) {
      view.current = { lon: focus.lon, lat: focus.lat, zoom: z1 };
      dirty.current = true;
      return;
    }
    const far = geoDistance([v.lon, v.lat], [focus.lon, focus.lat]);
    fly.current = {
      from: [v.lon, v.lat],
      to: [focus.lon, focus.lat],
      z0: v.zoom,
      z1,
      t0: performance.now(),
      ms: 500 + far * 520,
    };
  }, [focusKey, reduced]);

  const setup = () => {
    const v = view.current;
    proj
      .rotate([-v.lon, -v.lat])
      .scale((size / 2 - RIM) * v.zoom)
      .translate([size / 2, size / 2]);
    return proj;
  };

  useEffect(() => {
    const cv = canvas.current;
    if (!cv || !layers) return;
    const { dpr } = layers;
    cv.width = cv.height = Math.round(size * dpr);
    const g = cv.getContext('2d')!;
    dirty.current = true;
    let raf = 0;
    let last = 0;
    let onScreen = true;
    const io = new IntersectionObserver((es) => (onScreen = es.at(-1)!.isIntersecting));
    io.observe(cv);

    /** `rough`: hareket ederken kaba kıyı yeter, durunca ayrıntılısı çizilir */
    const draw = (rough: boolean) => {
      const v = view.current;
      const center: [number, number] = [v.lon, v.lat];
      const p = setup();
      const f = facing(v.lon, v.lat);
      const disc = { c: size / 2, r: p.scale() };
      const c = size / 2;
      const R = c - RIM;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, size, size);
      g.drawImage(layers.back, 0, 0, size, size);
      g.save();
      g.beginPath();
      g.arc(c, c, R, 0, 7);
      g.clip();

      g.beginPath();
      for (const line of graticule) traceLine(g, line, f, disc);
      g.strokeStyle = 'rgba(190,210,255,0.09)';
      g.lineWidth = 0.8;
      g.stroke();

      g.beginPath();
      // Yakınlaşınca görünen bölüm daralır: dışında kalan kıyı hiç hesaplanmaz
      const edge = Math.asin(1 / Math.max(1, v.zoom));
      for (const loop of (!rough && fine) || coarse) traceLoop(g, loop, f, disc, edge);
      g.fillStyle = '#3f6284';
      g.fill('evenodd');
      g.strokeStyle = '#b7d6f5';
      g.lineWidth = 0.9;
      g.stroke();

      g.drawImage(layers.shade, 0, 0, size, size);

      const seen = (lon: number, lat: number) => geoDistance(center, [lon, lat]) < 1.52;

      let chosen: { x: number; y: number } | null = null;
      for (const { p: pt, dx, dy } of spread) {
        if (pt.strength <= 0.02 || !seen(pt.lon, pt.lat)) continue;
        const xy = p([pt.lon, pt.lat]);
        if (!xy) continue;
        const x = xy[0] + dx;
        const y = xy[1] + dy;
        g.globalAlpha = pt.strength;
        if (pt.learned) {
          g.drawImage(light(SKY_COLORS[pt.domain]), x - 15, y - 15, 30, 30);
        } else {
          g.strokeStyle = '#ffffff';
          g.lineWidth = 1.2;
          g.fillStyle = 'rgba(8,12,34,0.7)';
          g.beginPath();
          g.arc(x, y, 3.2, 0, 7);
          g.fill();
          g.stroke();
        }
        if (pt.id === selected) chosen = { x, y };
      }
      g.globalAlpha = 1;

      if (arc && marks.length >= 2) {
        const line = geoInterpolate([marks[0].lon, marks[0].lat], [marks[1].lon, marks[1].lat]);
        g.beginPath();
        geoPath(p, g)({ type: 'LineString', coordinates: Array.from({ length: 61 }, (_, i) => line(i / 60)) });
        g.setLineDash([2, 6]);
        g.lineCap = 'round';
        g.lineWidth = 3;
        g.strokeStyle = '#ffffff';
        g.stroke();
        g.setLineDash([]);
      }
      g.restore();

      for (const m of marks) {
        if (!seen(m.lon, m.lat)) continue;
        const xy = p([m.lon, m.lat]);
        if (!xy || Math.hypot(xy[0] - c, xy[1] - c) > R) continue;
        pin(g, xy[0], xy[1], m.color);
        if (m.label) tag(g, m.label, xy[0], xy[1] + 16, size);
      }

      if (chosen) {
        g.strokeStyle = '#ffffff';
        g.lineWidth = 2.2;
        g.beginPath();
        g.arc(chosen.x, chosen.y, 12, 0, 7);
        g.stroke();
        if (label) tag(g, label, chosen.x, chosen.y + 28, size);
      }

      if (keyed.current) {
        g.strokeStyle = '#ffffff';
        g.lineWidth = 1.6;
        g.beginPath();
        g.arc(c, c, 13, 0, 7);
        for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
          g.moveTo(c + dx * 8, c + dy * 8);
          g.lineTo(c + dx * 21, c + dy * 21);
        }
        g.stroke();
      }

      g.beginPath();
      g.arc(c, c, R, 0, 7);
      g.strokeStyle = 'rgba(175,210,255,0.8)';
      g.lineWidth = 1.2;
      g.stroke();
    };

    let drawnRough = false;
    const frame = (time: number) => {
      raf = requestAnimationFrame(frame);
      if (!onScreen) return;
      const f = fly.current;
      const spinning = idle.current && !reduced;
      // Kendi dönerken saniyede ~30 kare: pil dostu, dönüş yine akıcı. Hızlı ekranda da 60’ı geçme
      if (time - last < (spinning && !f && !drag.current ? 30 : 14)) return;
      const dt = last ? Math.min(60, time - last) : 16;
      last = time;
      if (f) {
        const u = Math.min(1, (time - f.t0) / f.ms);
        const e = u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
        const [lon, lat] = geoInterpolate(f.from, f.to)(e);
        view.current = { lon, lat, zoom: f.z0 + (f.z1 - f.z0) * e };
        dirty.current = true;
        if (u >= 1) fly.current = null;
      } else if (spinning) {
        view.current.lon -= dt * 0.0045;
        dirty.current = true;
      }
      const rough = spinning || !!fly.current || drag.current !== null || time < busyUntil.current;
      // Değişen bir şey yoksa çizilmez; yalnızca hareket bitince kaba kıyının yerine ayrıntılısı gelir
      if (!dirty.current && (rough || !drawnRough)) return;
      dirty.current = false;
      drawnRough = rough;
      draw(rough);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
    };
  }, [size, layers, spread, marks, arc, selected, label, reduced, proj]);

  /* ---------- Dokunma ---------- */

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<{ moved: number; pinch: number } | null>(null);

  const zoomBy = (k: number) => {
    idle.current = false;
    const v = view.current;
    v.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.zoom * k));
    busyUntil.current = performance.now() + 180;
    dirty.current = true;
  };

  const pinchOf = () => {
    const [a, b] = [...pointers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };

  const onDown = (e: PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    drag.current = { moved: pointers.current.size > 1 ? 99 : (drag.current?.moved ?? 0), pinch: pinchOf() };
    idle.current = false;
    fly.current = null;
    keyed.current = false;
  };

  const onMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const prev = pointers.current.get(e.pointerId);
    const d = drag.current;
    if (!prev || !d) return;
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size > 1) {
      const now = pinchOf();
      if (d.pinch > 0) zoomBy(now / d.pinch);
      d.pinch = now;
      return;
    }
    d.moved += Math.hypot(dx, dy);
    if (d.moved < 5) return;
    const v = view.current;
    const k = DEG / ((size / 2 - RIM) * v.zoom);
    v.lon = ((v.lon - (dx * k) / Math.max(0.35, Math.cos(v.lat / DEG)) + 540) % 360) - 180;
    v.lat = Math.max(-85, Math.min(85, v.lat + dy * k));
    dirty.current = true;
  };

  const onUp = (e: PointerEvent<HTMLCanvasElement>) => {
    pointers.current.delete(e.pointerId);
    const d = drag.current;
    if (pointers.current.size > 0) return;
    drag.current = null;
    dirty.current = true;
    if (!d || d.moved >= 5) return;
    const box = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    if (Math.hypot(x - size / 2, y - size / 2) > size / 2 - RIM) return;
    if (onPick) {
      const ll = setup().invert?.([x, y]);
      if (ll) onPick(ll[1], ll[0]);
      return;
    }
    onSelect?.(nearest(x, y, 24));
  };

  /** Kürenin (x, y) noktasına en yakın ışık */
  const nearest = (x: number, y: number, reach: number): string | null => {
    const p = setup();
    let best: string | null = null;
    let near = reach;
    for (const { p: pt, dx, dy } of spread) {
      if (pt.strength <= 0.02 || geoDistance([view.current.lon, view.current.lat], [pt.lon, pt.lat]) > 1.52) continue;
      const xy = p([pt.lon, pt.lat]);
      if (!xy) continue;
      const dist = Math.hypot(xy[0] + dx - x, xy[1] + dy - y) - (pt.learned ? 5 : 0);
      if (dist < near) [best, near] = [pt.id, dist];
    }
    return best;
  };

  const onKey = (e: KeyboardEvent<HTMLCanvasElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const v = view.current;
    const turn = (e.shiftKey ? 3 : 12) / v.zoom;
    if (e.key === 'ArrowLeft') v.lon -= turn;
    else if (e.key === 'ArrowRight') v.lon += turn;
    else if (e.key === 'ArrowUp') v.lat += turn;
    else if (e.key === 'ArrowDown') v.lat -= turn;
    else if (e.key === '+' || e.key === '=') zoomBy(1.5);
    else if (e.key === '-') zoomBy(1 / 1.5);
    else if (e.key === 'Enter' || e.key === ' ') {
      if (onPick) onPick(v.lat, v.lon);
      else onSelect?.(nearest(size / 2, size / 2, Infinity));
    } else if (e.key === 'Escape' && onSelect) onSelect(null);
    else return;
    e.preventDefault();
    v.lon = ((v.lon + 540) % 360) - 180;
    v.lat = Math.max(-85, Math.min(85, v.lat));
    idle.current = false;
    fly.current = null;
    // Işık seçilince nişan kalkar, seçilenin adını örtmesin; ok tuşuyla geri gelir
    keyed.current = !!onPick || !['Enter', ' '].includes(e.key);
    if (e.key.startsWith('Arrow')) busyUntil.current = performance.now() + 180;
    dirty.current = true;
    const place = `${degrees(v.lat, 'kuzey', 'güney')}, ${degrees(v.lon, 'doğu', 'batı')}`;
    setSpoken(onPick && [' ', 'Enter'].includes(e.key) ? `İşaret kondu: ${place}` : place);
  };

  // Tekerlek yalnızca Ctrl ile (izleme dörtgeninde sıkıştırma): sayfa kaydırması bozulmasın
  useEffect(() => {
    const cv = canvas.current!;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      zoomBy(Math.exp(-e.deltaY / 180));
    };
    cv.addEventListener('wheel', onWheel, { passive: false });
    return () => cv.removeEventListener('wheel', onWheel);
  }, []);

  return (
    <div className="globe" ref={wrap}>
      <canvas
        ref={canvas}
        tabIndex={0}
        role="application"
        aria-label={ariaLabel}
        style={{ cursor: onPick ? 'crosshair' : 'grab' }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={(e) => {
          pointers.current.delete(e.pointerId);
          drag.current = null;
        }}
        onKeyDown={onKey}
        onFocus={(e) => {
          if (!e.currentTarget.matches(':focus-visible')) return;
          idle.current = false;
          keyed.current = dirty.current = true;
        }}
        onBlur={() => {
          keyed.current = false;
          dirty.current = true;
        }}
      />
      <span className="sr-only" role="status">
        {spoken}
      </span>
      <div className="globe-zoom">
        <button type="button" onClick={() => zoomBy(1.5)} aria-label="Yakınlaştır">
          +
        </button>
        <button type="button" onClick={() => zoomBy(1 / 1.5)} aria-label="Uzaklaştır">
          −
        </button>
      </div>
    </div>
  );
}

function pin(g: CanvasRenderingContext2D, x: number, y: number, color: string) {
  g.save();
  g.translate(x, y);
  g.beginPath();
  g.moveTo(0, 0);
  g.bezierCurveTo(-3, -9, -11, -13, -11, -22);
  g.arc(0, -22, 11, Math.PI, 0);
  g.bezierCurveTo(11, -13, 3, -9, 0, 0);
  g.closePath();
  g.fillStyle = color;
  g.strokeStyle = '#ffffff';
  g.lineWidth = 2;
  g.fill();
  g.stroke();
  g.beginPath();
  g.arc(0, -22, 4, 0, 7);
  g.fillStyle = '#ffffff';
  g.fill();
  g.restore();
}

function tag(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number) {
  g.font = '600 14px "Hanken Grotesk Variable", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const w = g.measureText(text).width + 18;
  const cx = Math.max(w / 2 + 2, Math.min(size - w / 2 - 2, x));
  g.fillStyle = 'rgba(8,22,66,0.88)';
  g.beginPath();
  g.roundRect(cx - w / 2, y - 12, w, 24, 8);
  g.fill();
  g.fillStyle = '#ffffff';
  g.fillText(text, cx, y + 0.5);
}
