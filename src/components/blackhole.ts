/**
 * Dönmeyen (Schwarzschild) bir karadelik ve çevresindeki kızgın disk.
 *
 * Işığın yolu u″ = −u + 1,5·u² denklemiyle (u = 1/r, uzunluk birimi Schwarzschild yarıçapı) bir kez
 * çözülüp tabloya yazılır. Ekran kartı her piksel için ışının diski nerede kestiğini tablodan okur:
 * diskin arkası bu yüzden deliğin üstünden bükülerek görünür, yaklaşan yanı Doppler etkisiyle parlar.
 * Işın izlemeye göre çok ucuzdur, telefonda da akıcı çalışır.
 */

/** Gölgenin kenarı: bundan yakın geçen ışık geri dönemez (√27/2) */
export const SHADOW = 2.598;
/** Diskin iç kenarı: madde bundan yakında kararlı dönemez */
const DISK_IN = 3;

const LUT_B = 384;
const LUT_PHI = 384;
const PHI_MAX = Math.PI * 3;
const B_SPLIT = 0.4;

/** Tablo sütunu → ışının deliği ıskalama uzaklığı; gölge kenarında sıklaşır */
export function impactAt(x: number, bMax: number): number {
  return x < B_SPLIT
    ? SHADOW * (1 - ((B_SPLIT - x) / B_SPLIT) ** 2)
    : SHADOW + (bMax - SHADOW) * ((x - B_SPLIT) / (1 - B_SPLIT)) ** 2;
}

/** Işının φ açısındaki 1/r değerleri; 0: kaçtı, 1,2: yutuldu */
export function rayPath(b: number, steps: number): Float32Array {
  const out = new Float32Array(steps);
  const sub = 3;
  const h = PHI_MAX / (steps - 1) / sub;
  const acc = (u: number) => -u + 1.5 * u * u;
  let u = 0;
  let v = 1 / Math.max(b, 1e-3);
  let ended = -1;
  for (let i = 0; i < steps; i++) {
    out[i] = ended >= 0 ? ended : u;
    for (let k = 0; k < sub && ended < 0; k++) {
      const k1 = v;
      const a1 = acc(u);
      const k2 = v + (h / 2) * a1;
      const a2 = acc(u + (h / 2) * k1);
      const k3 = v + (h / 2) * a2;
      const a3 = acc(u + (h / 2) * k2);
      const k4 = v + h * a3;
      const a4 = acc(u + h * k3);
      u += (h / 6) * (k1 + 2 * k2 + 2 * k3 + k4);
      v += (h / 6) * (a1 + 2 * a2 + 2 * a3 + a4);
      if (u >= 1.2) ended = 1.2;
      else if (u <= 0) ended = 0;
    }
  }
  return out;
}

/** Diskteki gaz tellerinin dokusu: açı yönünde uzar, sarmalanınca dikiş izi bırakmaz */
function gasTexture(w: number, h: number): Uint8Array {
  let seed = 11;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const sum = new Float32Array(w * h);
  for (const [cx, cy, amp] of [
    [6, 14, 0.42],
    [14, 34, 0.3],
    [34, 80, 0.18],
    [90, 128, 0.1],
  ]) {
    const grid = Array.from({ length: cx * cy }, rnd);
    for (let y = 0; y < h; y++) {
      const gy = (y / h) * cy;
      const y0 = Math.floor(gy) % cy;
      const y1 = (y0 + 1) % cy;
      const fy = (gy % 1) ** 2 * (3 - 2 * (gy % 1));
      for (let x = 0; x < w; x++) {
        const gx = (x / w) * cx;
        const x0 = Math.floor(gx) % cx;
        const x1 = (x0 + 1) % cx;
        const fx = (gx % 1) ** 2 * (3 - 2 * (gx % 1));
        const a = grid[y0 * cx + x0] * (1 - fx) + grid[y0 * cx + x1] * fx;
        const b = grid[y1 * cx + x0] * (1 - fx) + grid[y1 * cx + x1] * fx;
        sum[y * w + x] += (a * (1 - fy) + b * fy) * amp;
      }
    }
  }
  return Uint8Array.from(sum, (v) => Math.round(v * 255));
}

const VERT = `#version 300 es
in vec2 p;
void main() { gl_Position = vec4(p, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
uniform vec2 uSize;
uniform float uRs, uFlat, uTime, uOut, uBmax, uGlow;
uniform sampler2D uPath, uGas;
out vec4 color;
const float PI = 3.14159265;
const float BC = ${SHADOW};
const float RIN = ${DISK_IN.toFixed(1)};

float path(float b, float phi) {
  float x = b < BC
    ? ${B_SPLIT} - ${B_SPLIT} * sqrt(max(0.0, 1.0 - b / BC))
    : ${B_SPLIT} + ${(1 - B_SPLIT).toFixed(1)} * sqrt((b - BC) / (uBmax - BC));
  vec2 uv = vec2(x, phi / (3.0 * PI));
  return texture(uPath, uv * vec2(${((LUT_B - 1) / LUT_B).toFixed(6)}, ${((LUT_PHI - 1) / LUT_PHI).toFixed(6)}) + vec2(${(0.5 / LUT_B).toFixed(6)}, ${(0.5 / LUT_PHI).toFixed(6)})).r;
}

vec3 heat(float t) {
  vec3 c = mix(vec3(0.20, 0.022, 0.008), vec3(0.86, 0.22, 0.05), smoothstep(0.12, 0.46, t));
  c = mix(c, vec3(1.0, 0.60, 0.22), smoothstep(0.42, 0.72, t));
  c = mix(c, vec3(1.0, 0.90, 0.74), smoothstep(0.70, 1.02, t));
  return mix(c, vec3(0.86, 0.93, 1.0), smoothstep(1.05, 1.55, t));
}

float gas(float r, float a, float t) {
  float w = 2.3 * pow(RIN / r, 1.5);
  float T = 26.0;
  float f1 = fract(t / T), f2 = fract(t / T + 0.5);
  float v = r * 0.105;
  float n1 = texture(uGas, vec2((a - w * (f1 - 0.5) * T) / (2.0 * PI), v)).r;
  float n2 = texture(uGas, vec2((a - w * (f2 - 0.5) * T) / (2.0 * PI) + 0.37, v + 0.23)).r;
  return mix(n1, n2, abs(2.0 * f1 - 1.0));
}

void main() {
  vec2 q = (gl_FragCoord.xy - uSize * 0.5) / uRs;
  float b = max(length(q), 1e-3);
  vec2 e = q / b;
  float ci = uFlat, si = sqrt(1.0 - uFlat * uFlat);
  float phi0 = atan(ci, -e.y * si);
  vec3 sum = vec3(0.0);
  float alpha = 0.0;
  if (b < uBmax) {
    for (int k = 0; k < 3; k++) {
      float phi = phi0 + float(k) * PI;
      float u = path(b, phi);
      if (u <= 0.0005 || u >= 1.0) { if (u >= 1.0) break; continue; }
      float r = 1.0 / u;
      if (r < RIN || r > uOut) continue;
      float cp = cos(phi), sp = sin(phi);
      vec2 d = vec2(sp * e.x, -cp * si + sp * e.y * ci);
      float psi = atan(d.y, d.x);
      float speed = sqrt(0.5 / (r - 1.0));
      float shift = sqrt(1.0 - 1.5 / r) / (1.0 + speed * si * cos(psi));
      float g = gas(r, psi, uTime);
      float edge = smoothstep(RIN, RIN + 0.35, r) * (1.0 - smoothstep(mix(RIN, uOut, 0.22), uOut, r));
      float body = edge * smoothstep(0.24, 0.72, g + 0.24 * edge);
      float t = pow(RIN / r, 0.72) * shift * 1.18;
      float power = pow(shift, 2.4) * (0.35 + 1.25 * g) * pow(RIN / r, 0.9);
      vec3 c = heat(t) * power * 2.1;
      float a = clamp(body * 0.94, 0.0, 1.0);
      sum += (1.0 - alpha) * c * a;
      alpha += (1.0 - alpha) * a;
    }
  }
  float px = 1.2 / uRs;
  float inside = 1.0 - smoothstep(BC - px, BC + px, b);
  alpha += (1.0 - alpha) * inside;
  // Gölgenin kenarında deliği birkaç kez dolanan ışık: foton halkası
  float ring = exp(-pow((b - BC - 0.035) / 0.055, 2.0));
  sum += vec3(1.0, 0.78, 0.50) * ring * (0.55 - 0.38 * e.x * si);
  // Kızgın gazın çevreye saçtığı ışık
  float halo = exp(-max(0.0, b - BC) * 0.46) * (1.0 - inside);
  sum += vec3(1.0, 0.44, 0.16) * halo * uGlow * (1.0 - 0.45 * e.x * si);
  sum = 1.0 - exp(-sum * 1.25);
  // Işıma tuvalin kenarına varmadan biter
  float lim = min(uBmax, uSize.x * 0.5 / uRs);
  float fade = 1.0 - smoothstep(lim * 0.62, lim * 0.99, b);
  color = vec4(sum * fade, max(alpha * fade, 0.0));
}`;

export interface HoleFrame {
  /** Tuvalin kenarı (cihaz pikseli) */
  size: number;
  /** Schwarzschild yarıçapı (cihaz pikseli) */
  rs: number;
  flat: number;
  /** Diskin dış kenarı (rs) */
  out: number;
  /** Saniye */
  time: number;
}

export interface BlackHole {
  draw(f: HoleFrame): void;
  dispose(): void;
}

/** WebGL2 yoksa null; çağıran taraf sade bir halka çizer */
export function createBlackHole(canvas: HTMLCanvasElement, outMax: number): BlackHole | null {
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power' });
  if (!gl) return null;
  const compile = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    if (!gl.isContextLost()) console.warn('Karadelik çizilemedi:', gl.getProgramInfoLog(prog));
    return null;
  }
  gl.useProgram(prog);
  const bMax = outMax * 1.35;

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  const lut = new Float32Array(LUT_B * LUT_PHI);
  for (let i = 0; i < LUT_B; i++) {
    const ray = rayPath(impactAt(i / (LUT_B - 1), bMax), LUT_PHI);
    for (let j = 0; j < LUT_PHI; j++) lut[j * LUT_B + i] = ray[j];
  }
  const texture = (unit: number, wrap: number, upload: () => void) => {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    upload();
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  };
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  texture(0, gl.CLAMP_TO_EDGE, () =>
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, LUT_B, LUT_PHI, 0, gl.RED, gl.FLOAT, lut),
  );
  texture(1, gl.REPEAT, () =>
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 512, 256, 0, gl.RED, gl.UNSIGNED_BYTE, gasTexture(512, 256)),
  );

  const u = (name: string) => gl.getUniformLocation(prog, name);
  const at = { size: u('uSize'), rs: u('uRs'), flat: u('uFlat'), time: u('uTime'), out: u('uOut'), bmax: u('uBmax'), glow: u('uGlow') };
  gl.uniform1i(u('uPath'), 0);
  gl.uniform1i(u('uGas'), 1);
  gl.uniform1f(at.bmax, bMax);

  return {
    draw(f) {
      if (canvas.width !== f.size) canvas.width = canvas.height = f.size;
      gl.viewport(0, 0, f.size, f.size);
      gl.uniform2f(at.size, f.size, f.size);
      gl.uniform1f(at.rs, f.rs);
      gl.uniform1f(at.flat, f.flat);
      gl.uniform1f(at.out, f.out);
      gl.uniform1f(at.time, f.time);
      gl.uniform1f(at.glow, 0.2);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
