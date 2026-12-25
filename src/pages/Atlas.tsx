import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../app/context';
import { bringIntoView } from '../app/focus';
import { go } from '../app/router';
import { num } from '../app/format';
import { eraT, eraWindow, eraYear, gapYears, midYear, whenText, yearText } from '../lib/atlas';
import { DOMAIN_LABELS } from '../lib/schema';
import type { CardState, Derived } from '../lib/state';
import { isDue, recallNow } from '../lib/srs';
import { Globe, type GlobePoint } from '../components/Globe';
import { StarCard } from '../components/StarCard';
import { preloadImages } from '../components/CardImage';
import { isWide, useReducedMotion } from '../components/media';
import { IconPause, IconPlay } from '../components/Icons';

const TICKS = [-3000, -500, 500, 1500, 1800, 1900, 1950, 2000];

/** Durak, yazısı okunacak kadar sürer: kürenin uçuşu, sonra sözcük başına 0,28 saniye (dakikada yaklaşık 215 sözcük) */
const stopMs = ({ card }: CardState) => 2500 + 280 * `${card.label} ${card.why}`.split(/\s+/).length;

export default function Atlas() {
  const { data, loading } = useApp();
  if (!data || loading) return <p className="muted page">Harita açılıyor…</p>;
  return <AtlasView data={data} />;
}

function AtlasView({ data }: { data: Derived }) {
  const { now } = useApp();
  const reduced = useReducedMotion();
  /** null: bütün çağlar */
  const [year, setYear] = useState<number | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  /** Zaman yolculuğu: durdurulunca durak ekranda kalır, okunur; küreye, yıla ya da “Kapat”a dokununca biter */
  const [tour, setTour] = useState<'gidiyor' | 'durdu' | null>(null);
  const playing = tour === 'gidiyor';
  const top = useRef<HTMLElement>(null);

  const active = useMemo(() => data.states.filter((s) => !s.suspended), [data.states]);
  const dated = useMemo(
    () => active.filter((s) => s.card.when).sort((a, b) => midYear(a.card.when!) - midYear(b.card.when!)),
    [active],
  );
  const placed = useMemo(() => active.filter((s) => s.card.where), [active]);
  /** Yolculuğun durakları: yanan, tarihi ve yeri belli yıldızlar */
  const stops = useMemo(() => dated.filter((s) => !s.isNew && s.card.where), [dated]);

  const span = year === null ? 0 : eraWindow(year);
  const closeness = (s: CardState): number => {
    if (year === null) return 1;
    if (!s.card.when) return 0.05;
    const gap = gapYears(s.card.when, { from: year });
    return gap <= span ? 1 : Math.max(0.1, 0.5 - gap / (span * 8));
  };

  const points = useMemo<GlobePoint[]>(
    () =>
      placed.map((s) => ({
        id: s.card.id,
        lat: s.card.where!.lat,
        lon: s.card.where!.lon,
        domain: s.card.domain,
        learned: !s.isNew,
        strength: closeness(s) * (s.isNew ? 0.62 : 1),
      })),
    [placed, year, span],
  );

  const around = useMemo(
    () => (year === null ? [] : dated.filter((s) => gapYears(s.card.when!, { from: year }) <= span)),
    [dated, year, span],
  );

  const star = selected ? data.byId.get(selected) : undefined;

  const select = (id: string | null) => {
    setSelected(id);
    const s = id ? data.byId.get(id) : undefined;
    if (s?.card.when && !s.isNew) setYear(midYear(s.card.when));
  };
  /** Yolculuk biter; seçili yıldız da kalkar */
  const leave = (y: number | null = year) => {
    setTour(null);
    setSelected(null);
    setYear(y);
  };

  // Zaman yolculuğu: yanan yıldızları en eskiden yeniye gez
  const stopIndex = stops.findIndex((s) => s.card.id === selected);
  const next = stopIndex < 0 ? undefined : stops[stopIndex + 1];
  const nextId = next?.card.id;
  useEffect(() => {
    if (!playing) return;
    if (next?.card.image) preloadImages([next.card.image.src]);
    const here = stops[stopIndex];
    const timer = setTimeout(() => (nextId ? select(nextId) : setTour('durdu')), here ? stopMs(here) : 0);
    return () => clearTimeout(timer);
  }, [playing, selected, nextId]);

  // Telefonda küre küçülür, durağın yazısı altına gelir: ikisi birden görünsün
  useEffect(() => {
    if (playing && !isWide()) bringIntoView(top.current, 'start');
  }, [playing]);

  const togglePlay = () => {
    if (playing) return setTour('durdu');
    if (!next) select(stops[0].card.id);
    setTour('gidiyor');
  };

  const lit = placed.filter((s) => !s.isNew).length;
  const focus = star?.card.where ? { lat: star.card.where.lat, lon: star.card.where.lon, zoom: 1.7 } : null;

  return (
    <div className={`page wide atlas${tour ? ' touring' : ''}`}>
      {/* Menüden gelenin odağı buraya düşer: sıradaki durak küredir, atlanmaz */}
      <section ref={top} className="atlas-top" aria-label="Atlas, dünya küresi" data-start>
        <Globe
          points={points}
          selected={selected}
          label={star?.card.where?.name}
          focus={focus}
          spin
          onSelect={(id) => {
            setTour(null);
            select(id);
          }}
          ariaLabel={`Dünya küresi: ${placed.length} yerden ${lit} tanesi yanıyor. Ok tuşlarıyla çevir, artı ve eksiyle yakınlaştır, Enter ile ortaya en yakın ışığı seç. Aynı kartlar aşağıdaki zaman çizelgesinde de var.`}
        />

        <div className="atlas-side">
          {star ? (
            <StarCard
              state={star}
              recall={recallNow(star, data.scheduler, now)}
              target={data.settings.retention}
              due={isDue(star, now)}
              now={now}
              big={!!tour}
              named
              onClose={() => leave()}
            />
          ) : year === null ? (
            <header className="home-head">
              <h1>Nerede, ne zaman?</h1>
              <p>
                {num(placed.length)} yerden {num(lit)} tanesi yanıyor. Küreyi çevir, bir ışığa dokun ya da çağlar
                arasında gez.
              </p>
            </header>
          ) : (
            <header className="home-head">
              <h1>{yearText(year)}</h1>
              <p>
                {around.length ? `O yıllarda ${around.length} olay` : 'O yıllardan kartın yok'}
                {span > 3 && ` (${span} yıl önce ve sonrasıyla)`}.
              </p>
            </header>
          )}

          {stops.length >= 2 ? (
            <div className="row">
              <button type="button" className="btn btn-primary" onClick={togglePlay}>
                {playing ? <IconPause width={20} height={20} /> : <IconPlay width={20} height={20} />}
                {playing ? 'Durdur' : tour && next ? 'Sürdür' : 'Zaman yolculuğu'}
              </button>
              {tour && nextId && (
                <button type="button" className="btn" onClick={() => select(nextId)}>
                  Sonraki
                </button>
              )}
              {stopIndex >= 0 && (
                <span className="muted">
                  {stopIndex + 1}. durak, toplam {stops.length}
                </span>
              )}
              {(year !== null || star) && !playing && (
                <button type="button" className="btn btn-ghost" onClick={() => leave(null)}>
                  Bütün çağlar
                </button>
              )}
            </div>
          ) : (
            <p className="muted">Birkaç yıldız yakınca burada zaman yolculuğuna çıkabilirsin.</p>
          )}

          {year !== null && !tour && around.length > 0 && (
            <ul className="around">
              {around.map((s) => (
                <li key={s.card.id}>
                  <button
                    type="button"
                    className={`d-${s.card.domain}`}
                    aria-current={s.card.id === selected}
                    onClick={() => select(s.card.id)}
                  >
                    <span className={`dot${s.isNew ? ' hollow' : ''}`} />
                    {s.isNew ? (
                      <span className="muted">Henüz yanmadı, {DOMAIN_LABELS[s.card.domain]}</span>
                    ) : (
                      <>
                        <span>{s.card.label}</span>
                        <small>{whenText(s.card.when!)}</small>
                      </>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <Timeline
        dated={dated}
        year={year}
        span={span}
        selected={selected}
        smooth={playing && !reduced}
        onYear={leave}
      />

      {lit === 0 && (
        <button type="button" className="btn btn-primary" style={{ alignSelf: 'center' }} onClick={() => go('calis')}>
          İlk yıldızını yak
        </button>
      )}
    </div>
  );
}

/** Kaydırıcının sağ ucu: orada tek bir yıl değil, bütün çağlar görünür */
const LATEST = 1000;
const yearAt = (pos: number) => eraYear(pos / LATEST);

function Timeline({
  dated,
  year,
  span,
  selected,
  smooth,
  onYear,
}: {
  dated: readonly CardState[];
  year: number | null;
  span: number;
  selected: string | null;
  smooth: boolean;
  onYear: (y: number | null) => void;
}) {
  /** Kaydırıcının kendi yeri. Yıldan geri hesaplansa yuvarlama yüzünden ok tuşu bazı yıllarda takılırdı */
  const [pos, setPos] = useState(LATEST);
  const at = year === null ? LATEST : yearAt(pos) === year ? pos : Math.round(eraT(year) * LATEST);
  const move = (to: number) => {
    // Yakın yıllarda iki adım aynı yıla düşer: ok tuşunun her basışı yılı değiştirsin
    let p = to;
    while (p > 0 && p < LATEST && yearAt(p) === year) p += Math.sign(to - at);
    setPos(p);
    onYear(p === LATEST ? null : yearAt(p));
  };

  /** Aynı döneme düşen kartlar üst üste yığılır */
  const dots = useMemo(() => {
    const bins = new Map<number, number>();
    return dated.map((s) => {
      const bin = Math.round(eraT(midYear(s.card.when!)) * 88);
      const n = bins.get(bin) ?? 0;
      bins.set(bin, n + 1);
      return { s, left: (bin / 88) * 100, row: n };
    });
  }, [dated]);
  const rows = Math.max(1, ...dots.map((d) => d.row + 1));

  return (
    <section className="timeline" aria-label="Zaman çizelgesi">
      <div className="timeline-dots" style={{ height: rows * 9 + 8 }}>
        {year !== null && (
          <span
            className="timeline-window"
            style={{
              left: `${eraT(year - span) * 100}%`,
              width: `${Math.max(0.8, (eraT(year + span) - eraT(year - span)) * 100)}%`,
              transition: smooth ? 'left 0.9s ease-in-out, width 0.9s ease-in-out' : undefined,
            }}
          />
        )}
        {dots.map(({ s, left, row }) => (
          <span
            key={s.card.id}
            className={`tl-dot d-${s.card.domain}${s.isNew ? ' new' : ''}${s.card.id === selected ? ' on' : ''}`}
            style={{ left: `${left}%`, bottom: row * 9 + 3 }}
          />
        ))}
        <input
          type="range"
          min={0}
          max={LATEST}
          value={at}
          onChange={(e) => move(Number(e.target.value))}
          aria-label="Yıl seç"
          aria-valuetext={year === null ? 'bütün çağlar' : yearText(year)}
        />
      </div>
      <div className="timeline-ticks" aria-hidden>
        {TICKS.map((y) => (
          <span key={y} style={{ left: `${eraT(y) * 100}%` }}>
            {yearText(y)}
          </span>
        ))}
      </div>
    </section>
  );
}
