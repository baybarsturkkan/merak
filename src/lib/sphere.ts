/**
 * Kürenin kıyılarını ve ızgarasını ekrana düşürmenin hızlı yolu. d3-geo her karede her noktayı açıdan yeniden
 * hesaplıyordu; burada noktalar bir kez birim vektöre çevrilir, karede yalnızca döndürülür.
 */

/** Tuvalin burada kullanılan bölümü */
export type Pen = Pick<CanvasRenderingContext2D, 'moveTo' | 'lineTo' | 'arc' | 'closePath'>;

/** Bakış yönü: sırayla ekranın sağı, yukarısı ve bakana doğru olan birim vektörler */
export type Facing = readonly [number, number, number, number, number, number, number, number, number];

/** Kürenin ekrandaki yeri: ortası (kare tuvalde x = y) ve yarıçapı */
export interface Disc {
  c: number;
  r: number;
}

/** Kapalı kıyı çizgisi */
export interface Loop {
  /** Köşeler art arda: x, y, z */
  xyz: Float32Array;
  /** Köşelerin ortasına bakış ve oradan en uzak köşeye açı */
  at: readonly [number, number, number];
  reach: number;
  /** Tam karşısından bakınca dönüş yönü (+1, −1) */
  turn: number;
}

const RAD = Math.PI / 180;

/** [boylam, enlem] noktaları → birim vektörler */
export function toVectors(points: readonly (readonly number[])[]): Float32Array {
  const out = new Float32Array(points.length * 3);
  points.forEach(([lon, lat], i) => {
    const flat = Math.cos(lat * RAD);
    out[i * 3] = flat * Math.cos(lon * RAD);
    out[i * 3 + 1] = flat * Math.sin(lon * RAD);
    out[i * 3 + 2] = Math.sin(lat * RAD);
  });
  return out;
}

/** Ekranın ortasında (lon, lat) dururken bakış */
export function facing(lon: number, lat: number): Facing {
  const [sl, cl, sp, cp] = [Math.sin(lon * RAD), Math.cos(lon * RAD), Math.sin(lat * RAD), Math.cos(lat * RAD)];
  return [-sl, cl, 0, -sp * cl, -sp * sl, cp, cp * cl, cp * sl, sp];
}

/** Biri önde biri arkada iki köşe arasında, çizginin kürenin kenarına değdiği nokta */
function atRim(px: number, py: number, pz: number, x: number, y: number, z: number): [number, number] {
  const t = pz / (pz - z);
  const [ex, ey] = [px + (x - px) * t, py + (y - py) * t];
  const len = Math.hypot(ex, ey) || 1;
  return [ex / len, ey / len];
}

/** İki açı arasındaki kısa yol (−π, π] */
const shortWay = (d: number) => (d > Math.PI ? d - 2 * Math.PI : d <= -Math.PI ? d + 2 * Math.PI : d);

/**
 * Halkanın görünen yüzdeki bölümünü çizer. Arkaya geçen köşeler kürenin kenarına itilir; kıyı orada kenarı izler.
 * Dönüş, çizilen eğrinin işaretli alanıdır (birim çemberde, iki katı).
 */
function walk(pen: Pen | null, xyz: Float32Array, f: Facing, { c, r }: Disc): number {
  const n = xyz.length / 3;
  const depth = (i: number) => f[6] * xyz[i * 3] + f[7] * xyz[i * 3 + 1] + f[8] * xyz[i * 3 + 2];
  let first = 0;
  while (first < n && depth(first) < 0) first++;
  if (first === n) return 0;

  // Yarım pikselden kısa adım çizilmez; küçük ada bütün kalır, yoksa kaybolurdu
  const gap = n > 40 ? 0.5 / r : 0;
  let [lx, ly] = [0, 0];
  let area = 0;
  let [px, py, pz] = [0, 0, 0];
  /** Arka yüze geçişten beri: kenardaki ilk açı, son açı, alınan yol */
  let [from, angle, swept] = [0, 0, 0];
  for (let k = 0; k <= n; k++) {
    const i = ((first + k) % n) * 3;
    const [vx, vy, vz] = [xyz[i], xyz[i + 1], xyz[i + 2]];
    const x = f[0] * vx + f[1] * vy + f[2] * vz;
    const y = f[3] * vx + f[4] * vy + f[5] * vz;
    const z = f[6] * vx + f[7] * vy + f[8] * vz;
    if (k === 0) {
      pen?.moveTo(c + r * x, c - r * y);
      [lx, ly] = [x, y];
    } else {
      const [ex, ey] = pz < 0 !== z < 0 ? atRim(px, py, pz, x, y, z) : [0, 0];
      if (pz >= 0 && z < 0) {
        pen?.lineTo(c + r * ex, c - r * ey);
        area += px * ey - ex * py;
        from = angle = Math.atan2(ey, ex);
        swept = 0;
      }
      if (z < 0) {
        const a = Math.atan2(y, x);
        swept += shortWay(a - angle);
        angle = a;
      } else {
        if (pz < 0) {
          swept += shortWay(Math.atan2(ey, ex) - angle);
          // Ekranda y aşağı doğru büyür: açının işareti ters
          if (swept) pen?.arc(c, c, r, -from, -(from + swept), swept > 0);
          area += swept;
          [px, py] = [ex, ey];
          [lx, ly] = [ex, ey];
        }
        if (Math.abs(x - lx) + Math.abs(y - ly) >= gap) {
          pen?.lineTo(c + r * x, c - r * y);
          [lx, ly] = [x, y];
        }
        area += px * y - x * py;
      }
    }
    [px, py, pz] = [x, y, z];
  }
  pen?.closePath();
  return area;
}

/** Kapalı kıyıyı çizime hazırlar; son nokta ilkinin tekrarıdır (GeoJSON) */
export function makeLoop(ring: readonly (readonly number[])[]): Loop {
  const xyz = toVectors(ring.slice(0, -1));
  const sum = [0, 0, 0];
  xyz.forEach((v, i) => (sum[i % 3] += v));
  const len = Math.hypot(...sum) || 1;
  const at = [sum[0] / len, sum[1] / len, sum[2] / len] as const;
  let near = 1;
  for (let i = 0; i < xyz.length; i += 3) near = Math.min(near, at[0] * xyz[i] + at[1] * xyz[i + 1] + at[2] * xyz[i + 2]);
  const head = facing(Math.atan2(at[1], at[0]) / RAD, Math.asin(at[2]) / RAD);
  return { xyz, at, reach: Math.acos(Math.max(-1, near)), turn: Math.sign(walk(null, xyz, head, { c: 0, r: 1 })) };
}

/**
 * Halkanın içini yola ekler; hepsi bitince \`fill('evenodd')\` ile boyanır (göller böyle boş kalır).
 * \`edge\`: ortadan, görünen en uzak noktaya açı. Bütünüyle dışarıda kalan halka hesaplanmaz.
 */
export function traceLoop(pen: Pen, loop: Loop, f: Facing, disc: Disc, edge = Math.PI / 2): void {
  const { at, reach, turn, xyz } = loop;
  const away = Math.acos(Math.max(-1, Math.min(1, f[6] * at[0] + f[7] * at[1] + f[8] * at[2])));
  if (away - reach > edge) return;
  const area = walk(pen, xyz, f, disc);
  // Kürenin tam arkası bu halkanın içindeyse çizilen eğri dışını çevreler: bütün daireyle tersine çevrilir.
  // Ucundan görünen halkanın alanı sıfıra yakındır, işaretine bakılmaz
  if (area * turn < -1) {
    pen.moveTo(disc.c + disc.r, disc.c);
    pen.arc(disc.c, disc.c, disc.r, 0, 2 * Math.PI, false);
  }
}

/** Açık çizginin görünen bölümü (enlem ve boylam çizgileri) */
export function traceLine(pen: Pen, xyz: Float32Array, f: Facing, { c, r }: Disc): void {
  let [px, py, pz] = [0, 0, -1];
  for (let i = 0; i < xyz.length; i += 3) {
    const x = f[0] * xyz[i] + f[1] * xyz[i + 1] + f[2] * xyz[i + 2];
    const y = f[3] * xyz[i] + f[4] * xyz[i + 1] + f[5] * xyz[i + 2];
    const z = f[6] * xyz[i] + f[7] * xyz[i + 1] + f[8] * xyz[i + 2];
    if (i > 0 && pz < 0 !== z < 0) {
      const [ex, ey] = atRim(px, py, pz, x, y, z);
      if (z < 0) pen.lineTo(c + r * ex, c - r * ey);
      else pen.moveTo(c + r * ex, c - r * ey);
    } else if (z >= 0 && i === 0) {
      pen.moveTo(c + r * x, c - r * y);
    }
    if (z >= 0 && i > 0) pen.lineTo(c + r * x, c - r * y);
    [px, py, pz] = [x, y, z];
  }
}
