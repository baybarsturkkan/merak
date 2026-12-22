import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../app/context';
import { go } from '../app/router';
import { dueLabel, inDays, pct } from '../app/format';
import { DOMAIN_LABELS } from '../lib/schema';
import { introducedToday, type CardState } from '../lib/state';
import {
  buildSession,
  isDue,
  MAX_REPEATS_PER_SESSION,
  mulberry32,
  preview,
  recallNow,
  requeue,
  type FSRS,
  type QueueItem,
} from '../lib/srs';
import { matchAnswer, type MatchResult } from '../lib/match';
import { IconCheck, IconUndo, IconWarn, IconX } from '../components/Icons';
import { StudyFigure, preloadImages } from '../components/CardImage';
import { Kunye } from '../components/Kunye';
import { Sky } from '../components/Sky';
import { HorizonStrip } from '../components/HorizonStrip';
import { WhyInterval } from '../components/WhyInterval';

type Level = 1 | 2 | 3;
type Rating = 1 | 2 | 3 | 4;

interface Outcome {
  cardId: string;
  rating: Rating;
  isNew: boolean;
  confidence?: Level;
  curiosity?: Level;
  typed: string;
  ms: number;
}

const CURIOSITY: ReadonlyArray<{ v: Level; label: string; hint?: string }> = [
  { v: 1, label: 'Pek değil' },
  { v: 2, label: 'Biraz' },
  { v: 3, label: 'Çok' },
];

const CONFIDENCE: ReadonlyArray<{ v: Level; label: string; hint?: string }> = [
  { v: 1, label: 'Tahmin', hint: 'emin değilim' },
  { v: 2, label: 'Sanırım', hint: 'büyük ihtimalle' },
  { v: 3, label: 'Eminim', hint: 'kesin biliyorum' },
];

/** Hatırlananın üç derecesi; "Zorlanarak" da doğru cevaptır, yanlışa verilirse bütün süreler şişer */
const RECALLED: Array<{ v: Rating; label: string }> = [
  { v: 2, label: 'Zorlanarak' },
  { v: 3, label: 'Düşünerek' },
  { v: 4, label: 'Hemen' },
];

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function Calisma() {
  const { data, record, engine, loading } = useApp();
  const [queue, setQueue] = useState<QueueItem[] | null>(null);
  const [index, setIndex] = useState(0);
  const [repeats, setRepeats] = useState<Record<string, number>>({});
  const [results, setResults] = useState<Outcome[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  /** Geri alınabilecek son not ve ondan önceki sıra */
  const [undo, setUndo] = useState<{
    eventId: string;
    label: string;
    queue: QueueItem[];
    index: number;
    repeats: Record<string, number>;
  } | null>(null);
  const [round, setRound] = useState(0);
  /** Oturum başındaki hatırlama olasılıkları: şeritte ve özette yıldızların nereden kalktığı */
  const [before, setBefore] = useState<ReadonlyMap<string, number>>(new Map());

  useEffect(() => {
    // İlk indirme bitmeden sıra kurulmasın (önbellek boşken kartlar henüz gelmemiştir)
    if (queue || !data || loading) return;
    const now = new Date();
    const remaining = Math.max(0, data.settings.newPerDay - introducedToday(data.reviews, now));
    setBefore(new Map(data.states.map((s) => [s.card.id, recallNow(s, data.scheduler, now)])));
    setQueue(
      buildSession(data.states, {
        now,
        scheduler: data.scheduler,
        newRemaining: remaining,
        domainCuriosity: data.domainInterest,
        knownByLevel: data.knownByLevel,
        rng: mulberry32(now.getTime() >>> 0),
      }),
    );
  }, [data, queue, loading]);

  useEffect(() => {
    if (!queue || !data) return;
    preloadImages(queue.flatMap((it) => data.byId.get(it.cardId)?.card.image?.src ?? []));
  }, [queue, data]);

  // Her yeni kart sayfanın başından açılsın (önceki kartın kaydırması kalmasın)
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [index]);

  const done = !!queue && queue.length > 0 && index >= queue.length;
  useEffect(() => {
    if (done) void engine?.push();
  }, [done, engine]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3800);
    return () => clearTimeout(t);
  }, [toast]);

  const takeBack = () => {
    if (!undo) return;
    record({ type: 'tekrar-iptal', eventId: undo.eventId });
    setQueue(undo.queue);
    setIndex(undo.index);
    setRepeats(undo.repeats);
    setResults((r) => r.slice(0, -1));
    setRound((n) => n + 1);
    setUndo(null);
    setToast(null);
  };

  // Z: son notu geri al
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || e.altKey) return;
      if (e.key.toLowerCase() === 'z') takeBack();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const finish = () => {
    void engine?.push();
    go('bugun');
  };

  if (!data || !queue)
    return (
      <div className="session">
        <p className="muted">Hazırlanıyor…</p>
      </div>
    );

  if (queue.length === 0) return <NothingDue onExit={finish} />;
  if (done)
    return (
      <Summary
        results={results}
        before={before}
        onExit={finish}
        onUndo={undo ? takeBack : undefined}
        onAgain={() => {
          setQueue(null);
          setIndex(0);
          setRepeats({});
          setResults([]);
          setUndo(null);
        }}
      />
    );

  const item = queue[index];
  const state = data.byId.get(item.cardId);

  const advance = () => setIndex((i) => i + 1);

  const onGrade = (o: Outcome) => {
    const saved = record({
      type: 'tekrar',
      cardId: o.cardId,
      rating: o.rating,
      phase: o.isNew ? 'ontest' : 'tekrar',
      ...(o.confidence ? { confidence: o.confidence } : {}),
      ...(o.curiosity ? { curiosity: o.curiosity } : {}),
      ...(o.typed.trim() ? { typed: o.typed.trim().slice(0, 300) } : {}),
      ms: o.ms,
    });
    if (saved) {
      const label = RECALLED.find((g) => g.v === o.rating)?.label ?? 'Bilemedim';
      setUndo({ eventId: saved.id, label, queue, index, repeats });
    }
    setResults((r) => [...r, o]);
    if (o.rating === 1 && (repeats[o.cardId] ?? 0) < MAX_REPEATS_PER_SESSION) {
      setQueue(requeue(queue, index, { ...item, isNew: false }));
      setRepeats((r) => ({ ...r, [o.cardId]: (r[o.cardId] ?? 0) + 1 }));
    }
    if (o.rating === 1 && o.confidence === 3) setToast('Emin olduğun bir hataydı. Bu kart yarın da sorulacak.');
    advance();
  };

  return (
    <div className="session">
      <div className="session-top">
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          // Yarıda bırakılan oturumun da özeti var
          onClick={() => (results.length ? setIndex(queue.length) : finish())}
          aria-label="Oturumu bitir"
        >
          <IconX width={18} height={18} /> Bitir
        </button>
        <HorizonStrip queue={queue} index={index} before={before} results={results} data={data} />
        <span className="count">
          {index + 1} / {queue.length}
        </span>
        {undo && (
          <button
            type="button"
            className="btn btn-ghost btn-sm undo"
            onClick={takeBack}
            title={`Son not: ${undo.label}. Geri almak için tıkla ya da Z’ye bas.`}
          >
            <IconUndo width={18} height={18} /> Geri al
          </button>
        )}
      </div>

      {state ? (
        <CardRunner
          key={`${round}:${index}:${item.cardId}`}
          state={state}
          all={data.states}
          scheduler={data.scheduler}
          onGrade={onGrade}
          onFlag={(note) => {
            record({ type: 'isaret', cardId: item.cardId, note });
            setToast('Teşekkürler. Claude Code’da /kart-duzelt ile düzeltilecek.');
          }}
          onSuspend={() => {
            setUndo(null);
            record({ type: 'askiya-al', cardId: item.cardId });
            setToast('Bu kart artık sorulmayacak. Kartlar sayfasından geri alabilirsin.');
            advance();
          }}
        />
      ) : (
        <div className="study-card">
          <p>Bu kart artık destede yok.</p>
          <button type="button" className="btn" onClick={advance}>
            Sonraki karta geç
          </button>
        </div>
      )}

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}

function CardRunner({
  state,
  all,
  scheduler,
  onGrade,
  onFlag,
  onSuspend,
}: {
  state: CardState;
  all: readonly CardState[];
  scheduler: FSRS;
  onGrade: (o: Outcome) => void;
  onFlag: (note: string) => void;
  onSuspend: () => void;
}) {
  const { card, isNew } = state;
  const isChoice = card.type === 'hangisi';
  const [step, setStep] = useState<'soru' | 'cevap'>('soru');
  const [typed, setTyped] = useState('');
  const [choice, setChoice] = useState<string | null>(null);
  const [level, setLevel] = useState<Level | null>(null);
  const [flagging, setFlagging] = useState(false);
  const [flagNote, setFlagNote] = useState('');
  const shownAt = useRef(Date.now());
  // Hızlı tuş basışlarında ve çift dokunuşta adım/not iki kez işlenmesin
  const stepRef = useRef<'soru' | 'cevap'>('soru');
  const gradedRef = useRef(false);
  const options = useMemo(() => (card.options ? shuffle(card.options) : []), [card.options]);
  const now = useMemo(() => new Date(), [step]);
  const previews = useMemo(
    () => (step === 'cevap' ? preview(scheduler, state, now, isNew ? undefined : (level ?? undefined)) : null),
    [step, scheduler, state, now, isNew, level],
  );

  const match: MatchResult = isChoice
    ? choice === null
      ? 'bos'
      : choice === card.answer
        ? 'tam'
        : 'farkli'
    : matchAnswer(typed, card.answer, card.accept);
  const confidentMiss = !isNew && level === 3 && match === 'farkli';
  const suggested: Rating | null = isChoice
    ? match !== 'tam' || isNew || !level
      ? null
      : level === 1
        ? 1 // “Tahmin” deyip tutturmak bilmek sayılmaz
        : 3
    : match === 'tam'
      ? isNew
        ? 4
        : 3
      : match === 'yakin'
        ? 3
        : match === 'farkli'
          ? 1
          : null;

  const reveal = (lvl: Level) => {
    if (stepRef.current !== 'soru' || (isChoice && !choice)) return;
    stepRef.current = 'cevap';
    setLevel(lvl);
    setStep('cevap');
  };

  const grade = (rating: Rating) => {
    if (stepRef.current !== 'cevap' || gradedRef.current) return;
    gradedRef.current = true;
    onGrade({
      cardId: card.id,
      rating,
      isNew,
      typed: isChoice ? (choice ?? '') : typed,
      ms: Date.now() - shownAt.current,
      ...(isNew ? { curiosity: level ?? undefined } : { confidence: level ?? undefined }),
    });
  };

  const wrongChoice = isChoice && match !== 'tam';
  const missLabel = wrongChoice ? 'Anladım, devam' : isChoice ? 'Şansa tuttu' : isNew ? 'Bilmiyordum' : 'Hatırlamadım';

  // Klavye: 1-3 güven/merak, cevaptan sonra 1-4 not
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT') {
        if (e.key === 'Enter' && !e.shiftKey && t.tagName === 'TEXTAREA') {
          e.preventDefault();
          t.blur();
        }
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('dialog[open]')) return; // görsel büyütülmüşken not verilmesin
      const n = Number(e.key);
      if (stepRef.current === 'soru' && n >= 1 && n <= 3) {
        e.preventDefault(); // tuş, sonraki kartın kutusuna yazılmasın
        reveal(n as Level);
      } else if (stepRef.current === 'cevap' && n >= 1 && n <= 4) {
        e.preventDefault();
        grade(wrongChoice ? 1 : (n as Rating));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const levels = isNew ? CURIOSITY : CONFIDENCE;

  const answered = step === 'cevap';
  const figure = card.image ? (
    <StudyFigure image={card.image} veiled={card.image.show !== 'soru' && !answered} hideCredit={!answered} />
  ) : null;

  return (
    <article className={`study-card d-${card.domain}${figure ? ' with-figure' : ''}`}>
      {figure}
      <div className="study-main">
        <div className="row">
          <span className={`chip chip-domain d-${card.domain}`}>{DOMAIN_LABELS[card.domain]}</span>
          {isNew && <span className="chip chip-accent">Yeni kart</span>}
          {isChoice && <span className="chip">Hangisi?</span>}
          {state.flag && <span className="chip chip-warn">Hatalı işaretli</span>}
        </div>

        {card.context && <p className="context">{card.context}</p>}
        <h2 className={`question${step === 'cevap' ? ' small' : ''}`}>{card.question}</h2>

        {step === 'soru' && (
          <>
            {isChoice ? (
              <div className="options" role="group" aria-label="Seçenekler">
                {options.map((o) => (
                  <button
                    key={o}
                    type="button"
                    className="option"
                    aria-pressed={choice === o}
                    onClick={() => setChoice(o)}
                  >
                    {o}
                  </button>
                ))}
              </div>
            ) : (
              <label className="field">
                {isNew ? 'Tahminin' : 'Cevabın'}
                <textarea
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  rows={2}
                  placeholder={isNew ? 'Aklına ilk geleni yaz…' : 'Cevabı yaz ya da aklından söyle'}
                  autoFocus={isNew && !('ontouchstart' in window)}
                />
              </label>
            )}

            <div className="stack" style={{ gap: 8 }}>
              <span className="prompt-label">
                {isNew ? 'Cevabı ne kadar merak ediyorsun?' : 'Ne kadar eminsin?'}
                <span className="muted"> Seçince cevap açılır.</span>
              </span>
              <div className="choices">
                {levels.map((l) => (
                  <button
                    key={l.v}
                    type="button"
                    className="choice"
                    disabled={isChoice && !choice}
                    onClick={() => reveal(l.v)}
                  >
                    <kbd className="key" aria-hidden>
                      {l.v}
                    </kbd>
                    {l.label}
                    {l.hint && <small>{l.hint}</small>}
                  </button>
                ))}
              </div>
              {isChoice && !choice ? (
                <p className="muted small">Önce bir seçenek seç.</p>
              ) : (
                isNew && <p className="muted small">Önce tahmin et: yanılsan bile cevabı daha iyi hatırlarsın.</p>
              )}
            </div>
            {!isChoice && <p className="kbd-hint">Yazdıktan sonra Enter’a bas, ardından 1 · 2 · 3 ile seç.</p>}
          </>
        )}

        {step === 'cevap' && (
          <>
            {isChoice ? (
              <div className="options">
                {options.map((o) => (
                  <div
                    key={o}
                    className="option"
                    data-result={o === card.answer ? 'dogru' : o === choice ? 'yanlis' : undefined}
                  >
                    {o === card.answer ? '✓ ' : o === choice ? '✗ ' : ''}
                    {o}
                  </div>
                ))}
              </div>
            ) : (
              <>
                <div className="answer-box">
                  <span className="muted small">Doğru cevap</span>
                  <span className="answer">{card.answer}</span>
                </div>
                <YourAnswer typed={typed} match={match} isNew={isNew} />
              </>
            )}

            {confidentMiss && (
              <div className="callout callout-warn" role="alert">
                <IconWarn />
                <span>
                  <strong>Emin olduğun bir hata.</strong> Şaşırdığın düzeltme iyi akılda kalır, ama pekişmezse eski
                  yanlış geri gelir. Açıklamayı oku; yarın yine soracağız.
                </span>
              </div>
            )}

            <p className="why-text">{card.why}</p>

            <Kunye card={card} all={all} />

            {previews && (
              <div className="grade-bar">
                <div className={`grades${wrongChoice ? ' one' : ''}`}>
                  <div className="grade-miss">
                    <GradeButton
                      v={1}
                      label={missLabel}
                      when="birazdan yine"
                      suggested={suggested === 1}
                      onGrade={grade}
                    />
                  </div>
                  {!wrongChoice && (
                    <fieldset className="grade-hits">
                      <legend>{isNew || isChoice ? 'Biliyordum' : 'Hatırladım'}</legend>
                      {RECALLED.map((g) => (
                        <GradeButton
                          key={g.v}
                          v={g.v}
                          label={g.label}
                          when={inDays(previews[g.v].days)}
                          suggested={suggested === g.v}
                          onGrade={grade}
                        />
                      ))}
                    </fieldset>
                  )}
                </div>
                {!wrongChoice && <WhyInterval state={state} scheduler={scheduler} now={now} previews={previews} />}
              </div>
            )}
          </>
        )}

        <div className="card-tools">
          {flagging ? (
            <form
              className="stack"
              style={{ width: '100%' }}
              onSubmit={(e) => {
                e.preventDefault();
                if (!flagNote.trim()) return;
                onFlag(flagNote.trim());
                setFlagging(false);
                setFlagNote('');
              }}
            >
              <label className="field">
                Kartta ne yanlış?
                <textarea value={flagNote} onChange={(e) => setFlagNote(e.target.value)} rows={2} autoFocus />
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
            <>
              <button
                type="button"
                className="link-btn small"
                onClick={() => setFlagging(true)}
                title="Kartta yanlışlık varsa not bırak; Claude Code düzeltir."
              >
                Hata bildir
              </button>
              <button
                type="button"
                className="link-btn small"
                onClick={onSuspend}
                title="Kart çalışmadan çıkar; Kartlar sayfasından geri alabilirsin."
              >
                Bir daha sorma
              </button>
            </>
          )}
        </div>
      </div>
    </article>
  );
}

function GradeButton({
  v,
  label,
  when,
  suggested,
  onGrade,
}: {
  v: Rating;
  label: string;
  /** Kartın yeniden sorulacağı zaman */
  when: string;
  suggested: boolean;
  onGrade: (v: Rating) => void;
}) {
  return (
    <button
      type="button"
      className={`grade${v === 1 ? ' again' : ''}${suggested ? ' suggested' : ''}`}
      onClick={() => onGrade(v)}
      aria-label={`${label}, ${when} sorulur`}
    >
      <kbd className="key" aria-hidden>
        {v}
      </kbd>
      {label}
      <small>{when}</small>
    </button>
  );
}

function YourAnswer({ typed, match, isNew }: { typed: string; match: MatchResult; isNew: boolean }) {
  if (match === 'bos') {
    return (
      <p className="muted small">
        {isNew ? 'Tahmin yazmadın.' : 'Aklından söyledin. Aynı şeyi söylediysen hatırladın; “neredeyse” sayılmaz.'}
      </p>
    );
  }
  const badge =
    match === 'tam' ? (
      <span className="chip chip-good">
        <IconCheck width={14} height={14} /> Eşleşiyor
      </span>
    ) : match === 'yakin' ? (
      <span className="chip chip-accent">≈ Yakın</span>
    ) : (
      <span className="chip chip-warn">✗ Farklı</span>
    );
  return (
    <div className="yours">
      <span className="muted small">{isNew ? 'Tahminin:' : 'Senin cevabın:'}</span>
      <span className="typed">{typed}</span>
      {badge}
    </div>
  );
}

function NothingDue({ onExit }: { onExit: () => void }) {
  const { data, now } = useApp();
  const next = data?.states
    .filter((s) => !s.isNew && !s.suspended && s.fsrs.due > now)
    .sort((a, b) => a.fsrs.due.getTime() - b.fsrs.due.getTime())[0];
  return (
    <div className="session">
      <div className="study-card empty">
        <h2>Şu an düşen yıldız yok</h2>
        <p>
          {next
            ? `Sıradaki tekrar ${dueLabel(next.fsrs.due, now)}.`
            : 'Bugünkü yeni kart hakkını kullandın.'}{' '}
          Bu arada bir oyun oyna ya da bir şey oku.
        </p>
        <div className="row" style={{ justifyContent: 'center' }}>
          <button type="button" className="btn btn-primary" onClick={() => go('oyun')}>
            Oyun oyna
          </button>
          <button type="button" className="btn" onClick={() => go('okuma')}>
            Okuma ekle
          </button>
          <button type="button" className="btn btn-ghost" onClick={onExit}>
            Gökyüzüne dön
          </button>
        </div>
      </div>
    </div>
  );
}

function Summary({
  results,
  before,
  onExit,
  onUndo,
  onAgain,
}: {
  results: Outcome[];
  before: ReadonlyMap<string, number>;
  onExit: () => void;
  onUndo?: () => void;
  onAgain: () => void;
}) {
  const { data, now } = useApp();
  const [selected, setSelected] = useState<string | null>(null);
  const firstTry = new Map<string, Outcome>();
  for (const r of results) if (!firstTry.has(r.cardId)) firstTry.set(r.cardId, r);
  const recalls = [...firstTry.values()].filter((r) => !r.isNew);
  const ok = recalls.filter((r) => r.rating >= 2).length;
  const fresh = [...firstTry.values()].filter((r) => r.isNew).length;
  const confident = results.filter((r) => r.rating === 1 && r.confidence === 3);
  const studied = useMemo(() => new Set(results.map((r) => r.cardId)), [results]);
  // Oturumun bittiği an: az önce çalışılan kartların tazelenmiş hâli görünsün
  const at = useMemo(() => new Date(), []);
  const saved = recalls.filter((r) => data && !isDue(data.byId.get(r.cardId)!, at)).length;
  const sentence = [saved > 0 && `${saved} yıldız kurtuldu`, fresh > 0 && `${fresh} yeni yıldız doğdu`]
    .filter(Boolean)
    .join(', ');
  const left = data?.states.filter((s) => isDue(s, at > now ? at : now)).length ?? 0;
  const star = selected ? data?.byId.get(selected)?.card : undefined;

  return (
    <div className="session wide">
      <div className="summary">
        {data && (
          <Sky
            states={data.states}
            scheduler={data.scheduler}
            at={at > now ? at : now}
            from={before}
            selected={selected}
            spotlight={studied}
            onSelect={setSelected}
          >
            <div className="hub still">
              <strong>{data.states.filter((s) => !s.isNew && !s.suspended).length}</strong>
              <span>yıldız</span>
            </div>
          </Sky>
        )}
        <div className="summary-side">
          <h1>{sentence ? `${sentence}.` : 'Oturum bitti.'}</h1>
          {recalls.length > 0 && (
            <p>
              Tekrarlarda ilk denemede {ok} / {recalls.length} hatırladın ({pct(ok / recalls.length)}).
            </p>
          )}
          {star && (
            <p className="muted">
              Seçtiğin yıldız: <strong>{star.label ?? star.question}</strong>
            </p>
          )}
          {confident.length > 0 && (
            <div className="stack">
              <h2>Emin olup yanıldıkların</h2>
              <p className="sub">Yarın bir kez daha sorulacaklar: doğrusu pekişmezse eski yanlış geri gelir.</p>
              <ul className="plain">
                {confident.map((c, i) => {
                  const card = data?.byId.get(c.cardId)?.card;
                  return card ? (
                    <li key={i}>
                      {card.question} <strong>{card.answer}</strong>
                    </li>
                  ) : null;
                })}
              </ul>
            </div>
          )}
          {left > 0 && (
            <p>
              {left} yıldız hâlâ düşüyor.{' '}
              <button type="button" className="link-btn" onClick={onAgain}>
                Bir tur daha
              </button>
            </p>
          )}
          <div className="row">
            <button type="button" className="btn btn-primary btn-lg" onClick={onExit}>
              Gökyüzüne dön
            </button>
            <button type="button" className="btn btn-lg" onClick={() => go('oyun')}>
              Bir oyun oyna
            </button>
            {onUndo && (
              <button type="button" className="btn btn-ghost" onClick={onUndo}>
                <IconUndo width={18} height={18} /> Son notu geri al
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
