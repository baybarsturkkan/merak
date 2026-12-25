import { useDeferredValue, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useApp } from '../app/context';
import { dueLabel, num, pct } from '../app/format';
import { DOMAINS, DOMAIN_LABELS, type Domain } from '../lib/schema';
import { cardPhase, type CardPhase, type CardState } from '../lib/state';
import { isDue, recallNow } from '../lib/srs';
import { normalize } from '../lib/match';
import { formatDays, studyDay } from '../lib/dates';
import { CardImage } from '../components/CardImage';
import { AreaNav, Page } from '../components/Page';
import { AxisStar, RecallAxis } from '../components/Plots';

type Filter = 'hepsi' | CardPhase | 'askida' | 'hatali';

const FILTERS: Array<{ v: Filter; label: string }> = [
  { v: 'hepsi', label: 'Tüm durumlar' },
  { v: 'yeni', label: 'Yeni' },
  { v: 'ogreniliyor', label: 'Öğreniliyor' },
  { v: 'tekrar', label: 'Tekrarda' },
  { v: 'olgun', label: 'Olgun' },
  { v: 'askida', label: 'Sorulmayanlar' },
  { v: 'hatali', label: 'Hatalı işaretli' },
];

const PAGE = 60;

export function Kartlar() {
  const { data, now } = useApp();
  const [q, setQ] = useState('');
  const [domain, setDomain] = useState<Domain | 'hepsi'>('hepsi');
  const [filter, setFilter] = useState<Filter>('hepsi');
  const [limit, setLimit] = useState(PAGE);
  const [open, setOpen] = useState<string | null>(null);

  const query = useDeferredValue(q);
  // Sıra kart ilk görüldüğünde belirlenir, sayfa açıkken değişmez: “Bir daha sorma” denen kart elin altından kaçmasın
  const place = useRef(new Map<string, number>());
  const list = useMemo(() => {
    if (!data) return [];
    const nq = normalize(query);
    const at = place.current;
    // Karadeliğe en yakın olan en üstte; öğrenilmemişler ve sorulmayanlar sonda
    for (const s of data.states) {
      if (!at.has(s.card.id)) at.set(s.card.id, s.suspended ? 3 : s.isNew ? 2 : recallNow(s, data.scheduler, now));
    }
    return data.states
      .filter((s) => {
        if (filter === 'hepsi') return true;
        if (filter === 'askida') return s.suspended;
        if (filter === 'hatali') return !!s.flag;
        return cardPhase(s) === filter;
      })
      .filter((s) => {
        if (!nq) return true;
        const c = s.card;
        return normalize([c.question, c.answer, c.context ?? '', c.tags.join(' ')].join(' ')).includes(nq);
      })
      .sort((a, b) => at.get(a.card.id)! - at.get(b.card.id)! || a.card.id.localeCompare(b.card.id));
  }, [data, query, filter]);
  const shown = domain === 'hepsi' ? list : list.filter((s) => s.card.domain === domain);

  if (!data) return null;

  const more = () => {
    setLimit(limit + PAGE);
    // Klavyeyle gezen, yeni gelen ilk karttan sürdürür
    requestAnimationFrame(() =>
      document.querySelectorAll<HTMLElement>('.catalog-head')[limit]?.focus({ preventScroll: true }),
    );
  };

  const areas = [
    { key: 'hepsi' as const, label: 'Bütün alanlar', extra: num(list.length) },
    ...DOMAINS.map((d) => ({
      key: d,
      label: DOMAIN_LABELS[d],
      extra: num(list.filter((s) => s.card.domain === d).length),
    })),
  ];

  return (
    <Page
      title="Kartlar"
      lead={
        <p>
          {num(data.states.length)} kart, karadeliğe en yakın olandan başlayarak. Bildiğin kartı silmene gerek yok; bildikçe
          daha seyrek sorulur.
        </p>
      }
    >
      <div className="split">
        <div className="split-side">
          <AreaNav items={areas} value={domain} onChange={(d) => { setDomain(d); setLimit(PAGE); }} />
        </div>
        <div className="split-main">
          <div className="filters">
            <input
              type="search"
              placeholder="Soru, cevap ya da konu ara"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setLimit(PAGE);
              }}
              aria-label="Kartlarda ara"
            />
            <select value={filter} onChange={(e) => setFilter(e.target.value as Filter)} aria-label="Durum">
              {FILTERS.map((f) => (
                <option key={f.v} value={f.v}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>
          <p className="sr-only" role="status">
            {num(shown.length)} kart
          </p>
          {shown.length === 0 ? (
            <p className="muted">Bu aramaya uyan kart yok. Başka bir sözcük dene ya da alanı “Bütün alanlar” yap.</p>
          ) : (
            <div className="catalog" style={{ '--target': data.settings.retention } as CSSProperties}>
              {shown.slice(0, limit).map((s) => (
                <CardRow
                  key={s.card.id}
                  s={s}
                  now={now}
                  open={open === s.card.id}
                  onToggle={() => setOpen(open === s.card.id ? null : s.card.id)}
                />
              ))}
            </div>
          )}
          {shown.length > limit && (
            <button type="button" className="btn" style={{ alignSelf: 'flex-start' }} onClick={more}>
              {num(Math.min(PAGE, shown.length - limit))} kart daha göster
            </button>
          )}
        </div>
      </div>
    </Page>
  );
}

/** Commons küçük görseli; özgün boyuttaki dosyada olduğu gibi kalır */
const thumb = (src: string) => src.replace(/\/\d+px-/, '/250px-');

function CardRow({ s, now, open, onToggle }: { s: CardState; now: Date; open: boolean; onToggle: () => void }) {
  const { record, data } = useApp();
  const [note, setNote] = useState('');
  const [flagging, setFlagging] = useState(false);
  const c = s.card;
  const target = data?.settings.retention ?? 0.9;
  const reading = c.source?.readingId ? data?.readings.find((r) => r.id === c.source?.readingId) : undefined;

  const due = !s.isNew && !s.suspended && isDue(s, now);
  const status = s.suspended
    ? 'sorulmuyor'
    : s.isNew
      ? 'henüz doğmadı'
      : due
        ? 'tekrar vakti'
        : dueLabel(s.fsrs.due, now);

  return (
    <div className="catalog-item">
      <button type="button" className="catalog-head" aria-expanded={open} onClick={onToggle}>
        <RecallAxis target={target}>
          <AxisStar
            id={c.id}
            domain={c.domain}
            recall={s.isNew || !data ? null : recallNow(s, data.scheduler, now)}
            due={due}
            target={target}
          />
        </RecallAxis>
        <span className="catalog-title">
          <span>
            {c.question}
            {/* “Bu göl hangisidir?” tek başına anlaşılmaz; bağlam cevabı ele vermez */}
            {c.context && c.image?.show !== 'soru' && /(^|\s)bu\s/i.test(c.question) && <small>{c.context}</small>}
            {s.flag && <span className="serious">Hatalı diye işaretledin</span>}
          </span>
          {/* Görselin sorulduğu kart, görseli olmadan tanınmaz (“Bu göl hangisidir?”) */}
          {c.image?.show === 'soru' && (
            <img src={thumb(c.image.src)} alt="" loading="lazy" crossOrigin="anonymous" referrerPolicy="no-referrer" />
          )}
        </span>
        <span className={`catalog-when${due ? ' due' : ''}`}>
          <span>{DOMAIN_LABELS[c.domain]}</span>
          <span>{status}</span>
        </span>
      </button>
      {open && (
        <div className="catalog-body">
          {c.image && <CardImage image={c.image} compact />}
          {c.context && <p className="muted">{c.context}</p>}
          <p>
            <span className="muted">Cevap: </span>
            <strong>{c.answer}</strong>
          </p>
          {c.options && <p className="small muted">Seçenekler: {c.options.join(', ')}</p>}
          <p className="small">
            <span className="muted">Neden: </span>
            {c.why}
          </p>
          <dl className="kv">
            {reading && (
              <>
                <dt>Okuma</dt>
                <dd>{reading.title}</dd>
              </>
            )}
            {c.source?.ref && (
              <>
                <dt>Kaynak</dt>
                <dd>{c.source.ref}</dd>
              </>
            )}
            {!s.isNew && (
              <>
                <dt>Tekrar</dt>
                <dd>
                  {s.reviews.length} kez, {s.fsrs.lapses} unutma
                </dd>
                <dt>Dayanma süresi</dt>
                <dd>Olasılığın %90’a inmesi {s.fsrs.stability < 1 ? 'bir günden kısa' : formatDays(s.fsrs.stability)} sürer</dd>
                <dt>Şu an</dt>
                <dd>{pct(data && recallNow(s, data.scheduler, now))} hatırlama olasılığı</dd>
                <dt>Sonraki</dt>
                <dd>
                  {dueLabel(s.fsrs.due, now)}
                  {/* Gece yarısından sonra çalışma günü henüz bitmemiştir: “yarın”ın tarihi bugünü gösterirdi */}
                  {studyDay(s.fsrs.due) > studyDay(now) + 1 &&
                    ` (${s.fsrs.due.toLocaleDateString('tr-TR', { dateStyle: 'medium' })})`}
                </dd>
              </>
            )}
            {s.flag && (
              <>
                <dt>Hata notu</dt>
                <dd>{s.flag}</dd>
              </>
            )}
            <dt>Kimlik</dt>
            <dd>
              <code>{c.id}</code>
            </dd>
          </dl>
          {flagging ? (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                if (!note.trim()) return;
                record({ type: 'isaret', cardId: c.id, note: note.trim() });
                setFlagging(false);
                setNote('');
              }}
            >
              <label className="field">
                Kartta ne yanlış?
                <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} autoFocus />
              </label>
              <div className="row">
                <button type="submit" className="btn btn-sm">
                  Hatayı bildir
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFlagging(false)}>
                  Vazgeç
                </button>
              </div>
            </form>
          ) : (
            <div className="row">
              {s.flag ? (
                <button type="button" className="btn btn-sm" onClick={() => record({ type: 'isaret-cozuldu', cardId: c.id })}>
                  İşareti kaldır
                </button>
              ) : (
                <button type="button" className="btn btn-sm" onClick={() => setFlagging(true)}>
                  Hata bildir
                </button>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => record({ type: s.suspended ? 'geri-al' : 'askiya-al', cardId: c.id })}
                title={s.suspended ? 'Kart yeniden çalışmaya katılır.' : 'Kart çalışmadan çıkar; istediğinde geri alabilirsin.'}
              >
                {s.suspended ? 'Yeniden sor' : 'Bir daha sorma'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
