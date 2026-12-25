import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../app/context';
import { focusHeading } from '../app/focus';
import { go } from '../app/router';
import { num } from '../app/format';
import type { Card, Game } from '../lib/schema';
import type { Derived } from '../lib/state';
import { distanceKm, whenText } from '../lib/atlas';
import {
  CLOSE_UP,
  closeUpRounds,
  closeUpScore,
  closeUpZoom,
  correctSlot,
  fitsTimeline,
  TIMELINE,
  timelineDeck,
  WHERE,
  whereRounds,
  whereScore,
} from '../lib/games';
import { mulberry32 } from '../lib/srs';
import { preloadImages } from '../components/CardImage';
import { Globe, type GlobeMark } from '../components/Globe';
import { useReducedMotion } from '../components/media';
import { IconX } from '../components/Icons';
import { Page } from '../components/Page';

interface Info {
  id: Game;
  name: string;
  how: string;
  max: number;
  min: number;
  ready: (d: Derived) => number;
}

const GAMES: Info[] = [
  {
    id: 'yakin-plan',
    name: 'Yakın plan',
    how: 'Bir ayrıntıdan başlar, görsel yavaşça açılır. Ne kadar erken tanırsan o kadar puan.',
    max: CLOSE_UP.rounds * CLOSE_UP.best,
    min: 8,
    ready: (d) => d.states.filter((s) => s.card.image && s.card.label).length,
  },
  {
    id: 'zaman',
    name: 'Zaman çizgisi',
    how: 'Olayları doğru sıraya diz. Üç hakkın var.',
    max: TIMELINE.cards,
    min: 12,
    ready: (d) => d.states.filter((s) => s.card.when && s.card.label).length,
  },
  {
    id: 'nerede',
    name: 'Nerede?',
    how: 'Olay nerede oldu, eser nerede doğdu, roman nerede geçiyor? Kürede işaretle; yaklaştıkça puan artar.',
    max: WHERE.rounds * WHERE.best,
    min: 8,
    ready: (d) => d.states.filter((s) => s.card.where && s.card.label).length,
  },
];

export interface RoundLog {
  card: Card;
  good: boolean;
  note: string;
}

type Finish = (score: number, log: RoundLog[]) => void;

export default function Oyun() {
  const { data, loading, record } = useApp();
  const [game, setGame] = useState<Game | null>(null);
  const [seed, setSeed] = useState(0);
  const [result, setResult] = useState<{ score: number; log: RoundLog[]; best: number } | null>(null);

  // Menü, oyun ve sonuç arasında geçince odak yeni başlığa geçer (sayfa ilk açılışta App’e aittir)
  const screen = result ? 'sonuc' : game ? `${game}:${seed}` : 'menu';
  const shown = useRef(screen);
  useEffect(() => {
    if (shown.current === screen) return;
    shown.current = screen;
    focusHeading();
  }, [screen]);

  const menu = () => {
    setGame(null);
    setResult(null);
  };
  // Oyunun içindeyken menüden yeniden “Oyun”a basan listeye dönmek ister (router.ts, revisit)
  useEffect(() => {
    window.addEventListener('hashchange', menu);
    return () => window.removeEventListener('hashchange', menu);
  }, []);

  if (!data || loading) return <p className="muted page">Oyunlar hazırlanıyor…</p>;

  const start = (g: Game) => {
    setResult(null);
    setSeed(Date.now() >>> 0);
    setGame(g);
    window.scrollTo(0, 0);
  };
  const best = (g: Game) => Math.max(0, ...data.games.filter((x) => x.game === g).map((x) => x.score));

  if (!game) return <Menu data={data} best={best} onStart={start} />;

  const info = GAMES.find((g) => g.id === game)!;
  const finish: Finish = (score, log) => {
    setResult({ score, log, best: best(game) });
    record({ type: 'oyun', game, score, max: info.max });
    window.scrollTo(0, 0);
  };

  if (result) {
    return <Result info={info} {...result} onAgain={() => start(game)} onMenu={menu} />;
  }

  const props = { data, seed, onFinish: finish };
  return (
    <div className="page wide game" key={seed}>
      <div className="game-bar">
        <button type="button" className="btn btn-ghost btn-sm" onClick={menu}>
          <IconX width={18} height={18} /> Bırak
        </button>
        <h1>{info.name}</h1>
      </div>
      {game === 'yakin-plan' && <CloseUp {...props} />}
      {game === 'zaman' && <TimelineGame {...props} />}
      {game === 'nerede' && <Where {...props} />}
    </div>
  );
}

/* ---------- Seçim ---------- */

function Menu({ data, best, onStart }: { data: Derived; best: (g: Game) => number; onStart: (g: Game) => void }) {
  const art = useMemo(() => {
    const pick = (id: string) => data.byId.get(id)?.card.image?.src;
    return pick('sanat-0003') ?? data.states.find((s) => s.card.image)?.card.image?.src;
  }, [data]);

  return (
    <Page title="Oyunlar" lead={<p>Kartlarınla oynanır, önce öğrendiklerinle. Puanın tekrar zamanlarını değiştirmez.</p>}>
      <div className="games">
        {GAMES.map((g) => {
          const enough = g.ready(data) >= g.min;
          const b = best(g.id);
          return (
            <button
              key={g.id}
              type="button"
              className={`game-card ${g.id}`}
              disabled={!enough}
              onClick={() => onStart(g.id)}
            >
              <span className="game-art" aria-hidden>
                {g.id === 'yakin-plan' && art && (
                  <>
                    <img src={art} alt="" crossOrigin="anonymous" referrerPolicy="no-referrer" />
                    <i />
                  </>
                )}
                {g.id === 'zaman' && <TimelineArt />}
                {g.id === 'nerede' && <GlobeArt />}
              </span>
              <strong>{g.name}</strong>
              <span>{enough ? g.how : 'Bu oyun için biraz daha kart gerekiyor.'}</span>
              {b > 0 && (
                <small>
                  En iyi: {num(b)} / {num(g.max)}
                </small>
              )}
            </button>
          );
        })}
      </div>
    </Page>
  );
}

const TimelineArt = () => (
  <svg viewBox="0 0 300 200" preserveAspectRatio="xMidYMid slice">
    <path
      d="M-10 150 C60 150 70 60 140 74 S230 168 320 60"
      fill="none"
      stroke="#b7d6f5"
      strokeWidth="3"
      strokeDasharray="2 9"
      strokeLinecap="round"
    />
    {[
      [38, 132, 9, '#ff9b7a'],
      [98, 84, 13, '#ffffff'],
      [160, 80, 9, '#ecd873'],
      [214, 128, 16, '#ff8b70'],
      [270, 104, 10, '#c5abff'],
    ].map(([x, y, r, c], i) => (
      <circle key={i} cx={x} cy={y} r={r} fill={c as string} />
    ))}
  </svg>
);

const GlobeArt = () => (
  <svg viewBox="0 0 300 200" preserveAspectRatio="xMidYMid slice">
    <circle cx="150" cy="190" r="140" fill="#3f6284" />
    <g fill="none" stroke="#b7d6f5" strokeOpacity="0.55" strokeWidth="1.5">
      <circle cx="150" cy="190" r="140" />
      <ellipse cx="150" cy="190" rx="60" ry="140" />
      <ellipse cx="150" cy="190" rx="112" ry="140" />
      <path d="M10 190h280M29 120h242M66 77h168" />
    </g>
    <path
      d="M150 128c-4-13-20-20-20-38a20 20 0 0 1 40 0c0 18-16 25-20 38z"
      fill="#ff8b70"
      stroke="#fff"
      strokeWidth="3"
    />
    <circle cx="150" cy="90" r="7" fill="#fff" />
  </svg>
);

/* ---------- Sonuç ---------- */

function Result({
  info,
  score,
  log,
  best,
  onAgain,
  onMenu,
}: {
  info: Info;
  score: number;
  log: RoundLog[];
  best: number;
  onAgain: () => void;
  onMenu: () => void;
}) {
  const record = score > best;
  return (
    <div className="page wide">
      <div className="result-head">
        <p className="eyebrow">{info.name}</p>
        <h1 className="result-score">
          <span className="sr-only">{info.name} puanın: </span>
          {num(score)}
          <small> / {num(info.max)}</small>
        </h1>
        <p>
          {record && best > 0
            ? `Yeni rekor. Önceki en iyin ${num(best)} idi.`
            : best > 0
              ? `En iyi sonucun ${num(best)}.`
              : 'İlk sonucun kaydedildi.'}
        </p>
        <div className="row">
          <button type="button" className="btn btn-primary btn-lg" onClick={onAgain}>
            Yeniden oyna
          </button>
          <button type="button" className="btn btn-lg" onClick={onMenu}>
            Başka oyun
          </button>
          <button type="button" className="btn btn-ghost btn-lg" onClick={() => go('bugun')}>
            Gökyüzüne dön
          </button>
        </div>
      </div>
      <ul className="result-list">
        {log.map((r, i) => (
          <li key={i} data-good={r.good}>
            {r.card.image ? (
              <img src={r.card.image.src} alt="" crossOrigin="anonymous" referrerPolicy="no-referrer" />
            ) : (
              <span className={`result-blank d-${r.card.domain}`} />
            )}
            <div>
              <strong>{r.card.label}</strong>
              <span>{r.note}</span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface GameProps {
  data: Derived;
  seed: number;
  onFinish: Finish;
}

/** Yeni soruda odak soruya geçer: “Sonraki” düğmesi ekrandan kalkmıştır */
function useQuestionFocus(i: number) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (i > 0) ref.current?.focus({ preventScroll: true });
  }, [i]);
  return ref;
}

/* ---------- Yakın plan ---------- */

function CloseUp({ data, seed, onFinish }: GameProps) {
  // Oyun sürerken veri yenilense de sorular değişmesin
  const [rounds] = useState(() => closeUpRounds(data.states, mulberry32(seed)));
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [score, setScore] = useState(0);
  const log = useRef<RoundLog[]>([]);
  const img = useRef<HTMLImageElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const started = useRef(0);
  const reduced = useReducedMotion();
  const ask = useQuestionFocus(i);
  const round = rounds[i];

  useEffect(() => preloadImages(rounds.map((r) => r.card.image!.src)), [rounds]);

  useEffect(() => {
    if (!ready || picked) return;
    started.current = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const elapsed = t - started.current;
      // Hareket azaltılmışsa görsel basamak basamak açılır
      const shown = reduced ? Math.floor(elapsed / 4000) * 4000 : elapsed;
      if (img.current) img.current.style.transform = `scale(${closeUpZoom(shown)})`;
      if (bar.current) bar.current.style.transform = `scaleX(${Math.max(0, 1 - elapsed / (CLOSE_UP.seconds * 1000))})`;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [ready, picked, reduced, i]);

  const choose = (c: Card) => {
    if (picked || !ready) return;
    const ok = c.id === round.card.id;
    const gained = closeUpScore(performance.now() - started.current, ok);
    setPicked(c.id);
    setScore((s) => s + gained);
    log.current.push({ card: round.card, good: ok, note: ok ? `${gained} puan` : `Senin seçimin: ${c.label}` });
    if (img.current) img.current.style.transform = 'scale(1)';
  };

  const next = () => {
    if (i + 1 >= rounds.length) return onFinish(score, log.current);
    setPicked(null);
    setReady(false);
    setI(i + 1);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const n = Number(e.key);
      if (!picked && n >= 1 && n <= round.options.length) choose(round.options[n - 1]);
      else if (picked && e.key === 'Enter' && document.activeElement?.tagName !== 'BUTTON') next();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="closeup">
      <div className="closeup-frame" data-done={!!picked}>
        <img
          key={round.card.id}
          ref={img}
          src={round.card.image!.src}
          alt={picked ? round.card.image!.alt : 'Yakınlaştırılmış görsel'}
          crossOrigin="anonymous"
          referrerPolicy="no-referrer"
          style={{ transformOrigin: `${round.fx}% ${round.fy}%`, transform: `scale(${CLOSE_UP.maxZoom})` }}
          onLoad={() => setReady(true)}
          onError={() => (i + 1 < rounds.length ? setI(i + 1) : onFinish(score, log.current))}
        />
        {picked && (
          <a className="frame-credit" href={round.card.image!.page} target="_blank" rel="noreferrer noopener">
            {round.card.image!.credit}
          </a>
        )}
      </div>
      <div className="closeup-side">
        <p className="game-status">
          <span>
            {i + 1} / {rounds.length}
          </span>
          <strong>{num(score)} puan</strong>
        </p>
        <span className="timebar" aria-hidden>
          <span ref={bar} />
        </span>
        <h2 ref={ask} tabIndex={-1}>
          Bu görsel hangisi?
        </h2>
        <p className="sr-only" role="status">
          {picked && (picked === round.card.id ? 'Doğru.' : `Yanlış. Doğrusu: ${round.card.label}.`)}
        </p>
        <div className="options">
          {round.options.map((o, k) => (
            <button
              key={o.id}
              type="button"
              className="option"
              disabled={!!picked && o.id !== picked && o.id !== round.card.id}
              data-result={
                !picked ? undefined : o.id === round.card.id ? 'dogru' : o.id === picked ? 'yanlis' : undefined
              }
              onClick={() => choose(o)}
            >
              <kbd className="key" aria-hidden>
                {k + 1}
              </kbd>
              <span>
                {picked && (o.id === round.card.id ? '✓ ' : o.id === picked ? '✗ ' : '')}
                {o.label}
              </span>
            </button>
          ))}
        </div>
        {picked && (
          <>
            <p className="game-why">{round.card.why}</p>
            <button type="button" className="btn btn-primary btn-lg" onClick={next} autoFocus>
              {i + 1 < rounds.length ? 'Sonraki görsel' : 'Sonucu gör'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/* ---------- Zaman çizgisi ---------- */

function TimelineGame({ data, seed, onFinish }: GameProps) {
  const [deck] = useState(() => timelineDeck(data.states, mulberry32(seed)));
  const [line, setLine] = useState<Card[]>(() => deck.slice(0, 1));
  const [i, setI] = useState(1);
  const [lives, setLives] = useState<number>(TIMELINE.lives);
  const [score, setScore] = useState(0);
  const [last, setLast] = useState<{ id: string; ok: boolean } | null>(null);
  const log = useRef<RoundLog[]>([]);
  const card = deck[i];
  const over = !card || lives === 0;

  useEffect(() => preloadImages(deck.flatMap((c) => c.image?.src ?? [])), [deck]);

  const place = (slot: number) => {
    if (over) return;
    const ok = fitsTimeline(line, card, slot);
    const at = ok ? slot : correctSlot(line, card);
    setLine([...line.slice(0, at), card, ...line.slice(at)]);
    setLast({ id: card.id, ok });
    log.current.push({ card, good: ok, note: whenText(card.when!) });
    if (ok) setScore((s) => s + 1);
    else setLives((n) => n - 1);
    setI(i + 1);
  };

  return (
    <div className="order">
      <div className="order-now">
        <p className="game-status">
          <span>{over ? 'Bitti' : `${deck.length - i} kart kaldı`}</span>
          <span className="lives" role="img" aria-label={`${lives} hakkın kaldı`}>
            {Array.from({ length: TIMELINE.lives }, (_, k) => (
              <i key={k} data-on={k < lives} />
            ))}
          </span>
          <strong>{score} doğru</strong>
        </p>
        {over ? (
          <button
            type="button"
            className="btn btn-primary btn-lg"
            onClick={() => onFinish(score, log.current)}
            autoFocus
          >
            Sonucu gör
          </button>
        ) : (
          <article className="order-card" key={card.id}>
            {card.image && <img src={card.image.src} alt="" crossOrigin="anonymous" referrerPolicy="no-referrer" />}
            <div>
              <h2>{card.label}</h2>
              <p className="muted">Çizgide nereye girer?</p>
            </div>
          </article>
        )}
        <p className={last?.ok ? 'order-ok' : 'order-bad'} role="status">
          {last && (last.ok ? 'Doğru yer.' : 'Orası değildi, kart doğru yerine kondu.')}
          {last && <span className="sr-only"> {over ? 'Oyun bitti.' : `Sıradaki: ${card.label}.`}</span>}
        </p>
      </div>

      <ol className="order-line">
        {line.map((c, k) => (
          <li key={c.id}>
            {!over && (
              <Slot onClick={() => place(k)} label={k === 0 ? 'En başa' : 'Araya'} hint={`${c.label} öncesine`} />
            )}
            <div className="order-item" data-last={last?.id === c.id ? (last.ok ? 'ok' : 'bad') : undefined}>
              <strong>{whenText(c.when!)}</strong>
              <span>{c.label}</span>
            </div>
          </li>
        ))}
        {!over && (
          <li>
            <Slot onClick={() => place(line.length)} label="En sona" hint="son sıraya" />
          </li>
        )}
      </ol>
    </div>
  );
}

function Slot({ onClick, label, hint }: { onClick: () => void; label: string; hint: string }) {
  return (
    <button type="button" className="slot" onClick={onClick} aria-label={`${label}: ${hint}`}>
      {label}
    </button>
  );
}

/* ---------- Nerede? ---------- */

function Where({ data, seed, onFinish }: GameProps) {
  const [rounds] = useState(() => whereRounds(data.states, mulberry32(seed)));
  const [i, setI] = useState(0);
  const [guess, setGuess] = useState<{ lat: number; lon: number } | null>(null);
  const [km, setKm] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const log = useRef<RoundLog[]>([]);
  const ask = useQuestionFocus(i);
  const card = rounds[i];
  const target = card.where!;

  const marks = useMemo<GlobeMark[]>(() => {
    if (!guess) return [];
    const mine: GlobeMark = { ...guess, color: '#4aa8ff', label: km === null ? undefined : 'Senin tahminin' };
    return km === null ? [mine] : [mine, { lat: target.lat, lon: target.lon, color: '#ff6a3d', label: target.name }];
  }, [guess, km, target]);

  const focus = useMemo(() => {
    // Yeni soruda küre bütünüyle görünsün; önceki yerin yakınında kalmak ipucu verir
    if (km === null || !guess) return i === 0 ? null : { lat: 25, lon: 20 + i / 100, zoom: 1 };
    // İki nokta birlikte görünsün
    const zoom = Math.max(1, Math.min(5, 5200 / Math.max(600, km)));
    const near = km < 9000;
    const dLon = ((guess.lon - target.lon + 540) % 360) - 180;
    return near
      ? { lat: (guess.lat + target.lat) / 2, lon: target.lon + dLon / 2, zoom }
      : { lat: target.lat, lon: target.lon, zoom: 1 };
  }, [km === null, i]);

  const confirm = () => {
    if (!guess) return;
    const d = distanceKm(guess.lat, guess.lon, target.lat, target.lon);
    const gained = whereScore(d);
    setKm(d);
    setScore((s) => s + gained);
    log.current.push({
      card,
      good: gained >= 50,
      note: `${target.name}, ${num(Math.round(d))} km uzağını işaretledin`,
    });
  };

  const next = () => {
    if (i + 1 >= rounds.length) return onFinish(score, log.current);
    setGuess(null);
    setKm(null);
    setI(i + 1);
  };

  return (
    <div className="where">
      <Globe
        marks={marks}
        arc={km !== null}
        focus={focus}
        onPick={(lat, lon) => km === null && setGuess({ lat, lon })}
        ariaLabel="Dünya küresi. Ok tuşlarıyla çevir, artı ve eksiyle yakınlaştır, Enter ile ortadaki noktayı işaretle."
      />
      <div className="where-side">
        <p className="game-status">
          <span>
            {i + 1} / {rounds.length}
          </span>
          <strong>{num(score)} puan</strong>
        </p>
        <article className="order-card">
          {card.image && <img src={card.image.src} alt="" crossOrigin="anonymous" referrerPolicy="no-referrer" />}
          <div>
            <h2 ref={ask} tabIndex={-1}>
              {card.label}
            </h2>
            <p className="muted">{km === null ? 'Nerede? Küreyi çevir, yakınlaştır, dokun.' : target.name}</p>
          </div>
        </article>
        {km === null ? (
          <button type="button" className="btn btn-primary btn-lg" disabled={!guess} onClick={confirm}>
            {guess ? 'Burası' : 'Önce kürede bir yer seç'}
          </button>
        ) : (
          <>
            <p className="where-km" role="status">
              {num(Math.round(km))} km <span>{whereScore(km)} puan</span>
            </p>
            <p className="game-why">{card.why}</p>
            <button type="button" className="btn btn-primary btn-lg" onClick={next} autoFocus>
              {i + 1 < rounds.length ? 'Sonraki yer' : 'Sonucu gör'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
