import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import {
  geoDistance,
  geoGraticule10,
  geoInterpolate,
  geoOrthographic,
  geoPath,
  type GeoPermissibleObjects,
} from 'd3-geo';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import land110 from 'world-atlas/land-110m.json';
import { SKY_COLORS } from './Sky';
import { useReducedMotion } from './media';
import type { Domain } from '../lib/schema';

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
const toLand = (t: unknown) => feature(t as Topo, (t as Topo).objects.land) as GeoPermissibleObjects;

const coarse = toLand(land110);
let fine: GeoPermissibleObjects | null = null;
let fineLoad: Promise<void> | null = null;

/** Ayrıntılı kıyılar ayrı iner; gelmezse (çevrimdışı) kaba kıyılarla devam edilir */
function loadFine(): Promise<void> {
  fineLoad ??= import('world-atlas/land-50m.json').then(
    (m) => {
      fine = toLand(m.default);
    },
    () => {
      fineLoad = null;
    },
  );
  return fineLoad;
}

const DEG = 180 / Math.PI;
const graticule = geoGraticule10();
const MIN_ZOOM = 1;
const MAX_ZOOM = 7;
/** Kürenin çevresinde atmosfer ışıması için bırakılan pay */
const RIM = 20;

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
  const proj = useMemo(() => geoOrthographic().clipAngle(90).precision(0.3), []);

  /** Aynı şehirdeki noktalar üst üste binmesin: ayçiçeği dizilimi */
  const spread = useMemo(() => {
    const seen = new Map<string, number>();
    return points.map((p) => {
      const key = `${Math.round(p.lat)}|${Math.round(p.lon)}`;
      const i = seen.get(key) ?? 0;
      seen.set(key, i + 1);
      const r = i === 0 ? 0 : 8.5 * Math.sqrt(i);
      const a = i * 2.39996;
      return { p, dx: Math.cos(a) * r, dy: Math.sin(a) * r };
    });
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
    if (!cv || !size) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = cv.height = Math.round(size * dpr);
    const g = cv.getContext('2d')!;
    dirty.current = true;
    let raf = 0;
    let last = 0;

    const draw = () => {
      const v = view.current;
      const p = setup();
      const path = geoPath(p, g);
      const R = size / 2 - RIM;
      const moving = !!fly.current || drag.current !== null || idle.current;
      const c = size / 2;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, size, size);
      // Atmosfer: güneşin geldiği sol üstte daha parlak
      const air = g.createRadialGradient(c - 3, c - 4, R * 0.97, c, c, R + RIM);
      air.addColorStop(0, 'rgba(140,190,255,0.75)');
      air.addColorStop(0.3, 'rgba(105,155,255,0.28)');
      air.addColorStop(1, 'rgba(90,130,255,0)');
      g.fillStyle = air;
      g.fillRect(0, 0, size, size);
      g.save();
      g.beginPath();
      g.arc(c, c, R, 0, 7);
      g.clip();

      const sea = g.createRadialGradient(c - R * 0.35, c - R * 0.4, R * 0.1, c, c, R * 1.05);
      sea.addColorStop(0, '#1f3a78');
      sea.addColorStop(0.55, '#101c45');
      sea.addColorStop(1, '#070a1c');
      g.fillStyle = sea;
      g.fillRect(0, 0, size, size);

      g.beginPath();
      path(graticule);
      g.strokeStyle = 'rgba(190,210,255,0.09)';
      g.lineWidth = 0.8;
      g.stroke();

      g.beginPath();
      // Hareket ederken kaba kıyı yeter; durunca ayrıntılısı çizilir
      path(fine && !moving ? fine : coarse);
      g.fillStyle = '#3f6284';
      g.fill();
      g.strokeStyle = '#b7d6f5';
      g.lineWidth = 0.9;
      g.stroke();

      // Küre gölgesi
      const shade = g.createRadialGradient(c - R * 0.3, c - R * 0.35, R * 0.35, c, c, R);
      shade.addColorStop(0, 'rgba(4,6,18,0)');
      shade.addColorStop(0.75, 'rgba(4,6,18,0.2)');
      shade.addColorStop(1, 'rgba(4,6,18,0.72)');
      g.fillStyle = shade;
      g.fillRect(0, 0, size, size);

      const center: [number, number] = [v.lon, v.lat];
      const seen = (lon: number, lat: number) => geoDistance(center, [lon, lat]) < 1.52;

      let chosen: { x: number; y: number } | null = null;
      for (const pass of [0, 1]) {
        for (const { p: pt, dx, dy } of spread) {
          if ((pt.learned ? 1 : 0) !== pass || pt.strength <= 0.02 || !seen(pt.lon, pt.lat)) continue;
          const xy = p([pt.lon, pt.lat]);
          if (!xy) continue;
          const x = xy[0] + dx;
          const y = xy[1] + dy;
          const color = SKY_COLORS[pt.domain];
          g.globalAlpha = pt.strength;
          if (pt.learned) {
            const halo = g.createRadialGradient(x, y, 0, x, y, 15);
            halo.addColorStop(0, color);
            halo.addColorStop(0.35, color + '88');
            halo.addColorStop(1, color + '00');
            g.fillStyle = halo;
            g.beginPath();
            g.arc(x, y, 15, 0, 7);
            g.fill();
            g.fillStyle = '#ffffff';
            g.beginPath();
            g.arc(x, y, 3.6, 0, 7);
            g.fill();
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
      }
      g.globalAlpha = 1;

      if (arc && marks.length >= 2) {
        const line = geoInterpolate([marks[0].lon, marks[0].lat], [marks[1].lon, marks[1].lat]);
        g.beginPath();
        path({ type: 'LineString', coordinates: Array.from({ length: 61 }, (_, i) => line(i / 60)) });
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

      g.beginPath();
      g.arc(c, c, R, 0, 7);
      g.strokeStyle = 'rgba(175,210,255,0.8)';
      g.lineWidth = 1.2;
      g.stroke();
    };

    const frame = (time: number) => {
      raf = requestAnimationFrame(frame);
      const dt = last ? Math.min(60, time - last) : 16;
      last = time;
      const f = fly.current;
      if (f) {
        const u = Math.min(1, (time - f.t0) / f.ms);
        const e = u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
        const [lon, lat] = geoInterpolate(f.from, f.to)(e);
        view.current = { lon, lat, zoom: f.z0 + (f.z1 - f.z0) * e };
        dirty.current = true;
        if (u >= 1) fly.current = null;
      } else if (idle.current && !reduced) {
        view.current.lon -= dt * 0.0045;
        dirty.current = true;
      }
      if (!dirty.current) return;
      dirty.current = false;
      draw();
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [size, spread, marks, arc, selected, label, reduced, proj]);

  /* ---------- Dokunma ---------- */

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<{ moved: number; pinch: number } | null>(null);

  const zoomBy = (k: number) => {
    idle.current = false;
    const v = view.current;
    v.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.zoom * k));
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
    const p = setup();
    if (onPick) {
      const ll = p.invert?.([x, y]);
      if (ll) onPick(ll[1], ll[0]);
      return;
    }
    let best: string | null = null;
    let near = 24;
    for (const { p: pt, dx, dy } of spread) {
      if (pt.strength <= 0.02 || geoDistance([view.current.lon, view.current.lat], [pt.lon, pt.lat]) > 1.52) continue;
      const xy = p([pt.lon, pt.lat]);
      if (!xy) continue;
      const dist = Math.hypot(xy[0] + dx - x, xy[1] + dy - y) - (pt.learned ? 5 : 0);
      if (dist < near) [best, near] = [pt.id, dist];
    }
    onSelect?.(best);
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
        role="img"
        aria-label={ariaLabel}
        style={{ cursor: onPick ? 'crosshair' : 'grab' }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={(e) => {
          pointers.current.delete(e.pointerId);
          drag.current = null;
        }}
      />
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
