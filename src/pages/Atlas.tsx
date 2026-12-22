import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../app/context';
import { go } from '../app/router';
import { num } from '../app/format';
import { eraT, eraWindow, eraYear, gapYears, midYear, whenText, yearText } from '../lib/atlas';
import { DOMAIN_LABELS } from '../lib/schema';
import type { CardState, Derived } from '../lib/state';
import { isDue, recallNow } from '../lib/srs';
import { Globe, type GlobePoint } from '../components/Globe';
import { StarCard } from '../components/StarCard';
import { useReducedMotion } from '../components/media';
import { IconPause, IconPlay } from '../components/Icons';

const TICKS = [-3000, -500, 500, 1500, 1800, 1900, 1950, 2000];
const STOP_MS = 5200;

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
  const [playing, setPlaying] = useState(false);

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

  // Zaman yolculuğu: yanan yıldızları en eskiden yeniye gez
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    if (!playing) return;
    const i = stops.findIndex((s) => s.card.id === selected);
    timer.current = setTimeout(() => {
      const next = stops[i + 1];
      if (next) select(next.card.id);
      else setPlaying(false);
    }, STOP_MS);
    return () => clearTimeout(timer.current);
  }, [playing, selected, stops]);

  const togglePlay = () => {
    if (playing) return setPlaying(false);
    const i = stops.findIndex((s) => s.card.id === selected);
    if (i < 0 || i === stops.length - 1) select(stops[0].card.id);
    setPlaying(true);
  };

  const lit = placed.filter((s) => !s.isNew).length;
  const stopIndex = stops.findIndex((s) => s.card.id === selected);
  const focus = star?.card.where ? { lat: star.card.where.lat, lon: star.card.where.lon, zoom: 1.7 } : null;

  return (
    <div className="page wide atlas">
      <section className="atlas-top">
        <Globe
          points={points}
          selected={selected}
          label={star?.card.where?.name}
          focus={focus}
          spin
          onSelect={(id) => {
            setPlaying(false);
            select(id);
          }}
          ariaLabel={`Dünya küresi: ${placed.length} yerden ${lit} tanesi yanıyor. Aynı kartlar aşağıdaki zaman çizelgesinde ve listede de var.`}
        />

        <div className="atlas-side">
          {star ? (
            <StarCard
              key={star.card.id}
              state={star}
              recall={recallNow(star, data.scheduler, now)}
              target={data.settings.retention}
              due={isDue(star, now)}
              now={now}
              big={playing}
              onClose={() => {
                setPlaying(false);
                setSelected(null);
              }}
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
                {playing ? 'Durdur' : 'Zaman yolculuğu'}
              </button>
              {stopIndex >= 0 && (
                <span className="muted">
                  {stopIndex + 1}. durak, toplam {stops.length}
                </span>
              )}
              {(year !== null || star) && !playing && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    setSelected(null);
                    setYear(null);
                  }}
                >
                  Bütün çağlar
                </button>
              )}
            </div>
          ) : (
            <p className="muted">Birkaç yıldız yakınca burada zaman yolculuğuna çıkabilirsin.</p>
          )}

          {year !== null && !playing && around.length > 0 && (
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
        onYear={(y) => {
          setPlaying(false);
          setSelected(null);
          setYear(y);
        }}
      />

      {lit === 0 && (
        <button type="button" className="btn btn-primary" style={{ alignSelf: 'center' }} onClick={() => go('calis')}>
          İlk yıldızını yak
        </button>
      )}
    </div>
  );
}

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
  onYear: (y: number) => void;
}) {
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
          max={1000}
          value={year === null ? 1000 : Math.round(eraT(year) * 1000)}
          onChange={(e) => onYear(eraYear(Number(e.target.value) / 1000))}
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
