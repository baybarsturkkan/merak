import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { encode } from 'uqr';
import { CODE_LENGTH, cleanCode, isPairText, makeCode, seal, showCode, unseal, type PairPayload } from '../lib/pair';
import type { Connection } from '../store/config';
import { IconWarn } from './Icons';

const VISIBLE_MS = 3 * 60_000;

/** Bağlı cihazda: bağlantıyı başka cihaza taşıyan karekod */
export function ShowPairing({ conn }: { conn: Connection }) {
  const [qr, setQr] = useState<{ path: string; size: number; code: string } | null>(null);
  /** Öbür cihaz okudu: karekod kalkar, kod görünür. İkisi aynı karede durmaz */
  const [scanned, setScanned] = useState(false);
  const [busy, setBusy] = useState(false);

  // Ekranda unutulmasın
  useEffect(() => {
    if (!qr) return;
    const t = setTimeout(() => setQr(null), VISIBLE_MS);
    return () => clearTimeout(t);
  }, [qr]);

  const create = async () => {
    if (busy) return;
    setBusy(true);
    const code = makeCode();
    const text = await seal({ repo: conn.repo, token: conn.token, branch: conn.branch }, code);
    const { data, size } = encode(text, { ecc: 'M', border: 3 });
    let path = '';
    data.forEach((row, y) => row.forEach((on, x) => (path += on ? `M${x} ${y}h1v1h-1z` : '')));
    setScanned(false);
    setQr({ path, size, code });
    setBusy(false);
  };

  if (!qr) {
    return (
      <div className="row">
        <button type="button" className="btn btn-primary" onClick={create} aria-disabled={busy}>
          {busy ? 'Hazırlanıyor…' : 'Karekod göster'}
        </button>
      </div>
    );
  }
  if (scanned) {
    return (
      <div className="stack">
        <div data-focus>
          <p>Öbür cihaza şu kodu yaz:</p>
          <p className="pair-code" aria-hidden>
            {showCode(qr.code)}
          </p>
          <p className="sr-only">{[...qr.code].join(' ')}</p>
        </div>
        <div className="row">
          <button type="button" className="btn btn-sm" onClick={() => setQr(null)}>
            Bağlandı
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={create} aria-disabled={busy}>
            Okuyamadı, yeni karekod göster
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="pair">
      <svg viewBox={`0 0 ${qr.size} ${qr.size}`} role="img" aria-label="Bağlantı karekodu" shapeRendering="crispEdges">
        <rect width={qr.size} height={qr.size} fill="#ffffff" />
        <path d={qr.path} fill="#0d1d3c" />
      </svg>
      <div className="stack">
        <ol className="steps">
          <li>Öbür cihazda Merak’ı aç.</li>
          <li>“Karekodu tara”ya bas, kamerayı buraya tut.</li>
          <li>Kod isteyince aşağıdaki düğmeye bas.</li>
        </ol>
        <div className="row">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setScanned(true)}>
            Okudu, kodu göster
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setQr(null)}>
            Vazgeç
          </button>
        </div>
        <p className="muted small">
          Karekod ile kod birlikte depona erişim verir, bu yüzden aynı anda görünmezler. Üç dakika sonra ikisi de
          kaybolur.
        </p>
      </div>
    </div>
  );
}

type Scan = (image: ImageData) => string | null;

async function loadScanner(): Promise<Scan> {
  const { default: jsQR } = await import('jsqr');
  return (img) => jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })?.data ?? null;
}

/** Telefonda: karekodu tara, kodu yaz, bağlan */
export function ScanPairing({ onPaired }: { onPaired: (p: PairPayload) => void | Promise<void> }) {
  const [phase, setPhase] = useState<'hazir' | 'tara' | 'kod'>('hazir');
  const [sealed, setSealed] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);

  const found = (text: string) => {
    if (!isPairText(text)) return setError('Bu karekod Merak’a ait değil.');
    setError(null);
    setSealed(text);
    setPhase('kod');
  };

  useEffect(() => {
    if (phase !== 'tara') return;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let alive = true;
    void (async () => {
      try {
        const [scan, cam] = await Promise.all([
          loadScanner(),
          navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } }),
        ]);
        stream = cam;
        if (!alive) return cam.getTracks().forEach((t) => t.stop());
        const v = video.current!;
        v.srcObject = cam;
        await v.play();
        const cv = document.createElement('canvas');
        const g = cv.getContext('2d', { willReadFrequently: true })!;
        const look = () => {
          if (!alive) return;
          if (v.videoWidth) {
            const k = Math.min(1, 900 / Math.max(v.videoWidth, v.videoHeight));
            cv.width = v.videoWidth * k;
            cv.height = v.videoHeight * k;
            g.drawImage(v, 0, 0, cv.width, cv.height);
            const text = scan(g.getImageData(0, 0, cv.width, cv.height));
            if (text) return found(text);
          }
          timer = setTimeout(look, 160);
        };
        look();
      } catch {
        if (!alive) return;
        setPhase('hazir');
        setError('Kamera açılamadı. İzin ver ya da karekodun fotoğrafını seç.');
      }
    })();
    return () => {
      alive = false;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [phase]);

  const fromPhoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const [scan, bmp] = await Promise.all([loadScanner(), createImageBitmap(file)]);
      const k = Math.min(1, 1400 / Math.max(bmp.width, bmp.height));
      const cv = document.createElement('canvas');
      cv.width = bmp.width * k;
      cv.height = bmp.height * k;
      const g = cv.getContext('2d')!;
      g.drawImage(bmp, 0, 0, cv.width, cv.height);
      const text = scan(g.getImageData(0, 0, cv.width, cv.height));
      if (text) found(text);
      else setError('Fotoğrafta karekod bulunamadı. Daha yakından ve net çek.');
    } catch {
      setError('Fotoğraf açılamadı.');
    }
  };

  const connect = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onPaired(await unseal(sealed, code));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      {phase === 'hazir' && (
        <div className="row">
          <button type="button" className="btn btn-primary btn-lg" onClick={() => setPhase('tara')}>
            Karekodu tara
          </button>
          <label className="btn btn-lg">
            Fotoğraftan oku
            <input type="file" accept="image/*" className="sr-only" onChange={fromPhoto} />
          </label>
        </div>
      )}
      {phase === 'tara' && (
        <>
          <video ref={video} className="pair-video" playsInline muted aria-label="Kamera görüntüsü" />
          <button type="button" className="btn" onClick={() => setPhase('hazir')}>
            Vazgeç
          </button>
        </>
      )}
      {phase === 'kod' && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void connect();
          }}
        >
          <label className="field">
            Karekod okundu. Öbür cihazda “Okudu, kodu göster”e bas, çıkan {CODE_LENGTH} karakteri yaz
            <input
              type="text"
              className="pair-input"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              autoFocus
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={CODE_LENGTH + 2}
              placeholder={showCode('X'.repeat(CODE_LENGTH))}
            />
          </label>
          <div className="row">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={cleanCode(code).length !== CODE_LENGTH}
              aria-disabled={busy}
            >
              {busy ? 'Bağlanıyor…' : 'Bağlan'}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setPhase('hazir')}>
              Yeniden tara
            </button>
          </div>
        </form>
      )}
      {error && (
        <div className="callout callout-warn" role="alert">
          <IconWarn />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
