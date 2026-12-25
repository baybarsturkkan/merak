import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useApp } from '../app/context';
import { go, routeDetail } from '../app/router';
import { dueLabel, inDays, pct } from '../app/format';
import { studyDay } from '../lib/dates';
import { DOMAIN_LABELS, type EventInput } from '../lib/schema';
import { introducedToday, type CardState } from '../lib/state';
import {
  buildSession,
  isDue,
  MAX_REPEATS_PER_SESSION,
  MIN_REQUEUE_GAP,
  mulberry32,
  preview,
  recallNow,
  requeue,
  SHORT_TOUR,
  type FSRS,
  type QueueItem,
} from '../lib/srs';
import { answerBook, matchAnswer, type MatchResult } from '../lib/match';
import { IconCheck, IconUndo, IconWarn, IconX } from '../components/Icons';
import { StudyFigure, preloadImages } from '../components/CardImage';
import { Kunye } from '../components/Kunye';
import { Sky } from '../components/Sky';
import { HorizonStrip } from '../components/HorizonStrip';
import { WhyInterval } from '../components/WhyInterval';
import { NoCards } from '../components/NoCards';
import { SyncTrouble } from '../components/SyncTrouble';
import { useNarrow } from '../components/media';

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
  /** Bugün daha önce de soruldu: “ilk denemede” sayılmaz */
  repeat?: boolean;
  /** “Emin olduğun bir hata” uyarısı cevabın yanında gösterildi */
  warned?: boolean;
}

/** Bildirimin ekranda kalma süresi: on sözcük rahatça okunsun */
const TOAST_MS = 6500;

const CURIOSITY: ReadonlyArray<{ v: Level; label: string }> = [
  { v: 1, label: 'Pek değil' },
  { v: 2, label: 'Biraz' },
  { v: 3, label: 'Çok' },
];

const CONFIDENCE: ReadonlyArray<{ v: Level; label: string }> = [
  { v: 1, label: 'Tahmin' },
  { v: 2, label: 'Sanırım' },
  { v: 3, label: 'Eminim' },
];

/** Yeni açılan düğmelere bu süre dolmadan basılamaz: çift dokunuşun ikincisi cevabı okutmadan not verdirmesin */
const SETTLE_MS = 400;
/** Cevap açılınca “neden?”in en az iki satırı görünmeli */
const WHY_LINES_PX = 56;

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
  const { data, record, engine, loading, status } = useApp();
  const [queue, setQueue] = useState<QueueItem[] | null>(null);
  const [index, setIndex] = useState(0);
  const [repeats, setRepeats] = useState<Record<string, number>>({});
  const [results, setResults] = useState<Outcome[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  /** Geri alınabilecek son iş (not ya da “bir daha sorma”) ve ondan önceki sıra */
  const [undo, setUndo] = useState<{
    event: EventInput;
    label: string;
    results: Outcome[];
    queue: QueueItem[];
    index: number;
    repeats: Record<string, number>;
    answer?: Outcome;
  } | null>(null);
  /** Geri alınan notun cevabı: soru baştan sorulmaz, not yeniden seçilir */
  const [resume, setResume] = useState<Outcome | null>(null);
  const [round, setRound] = useState(0);
  /** Oturum başındaki hatırlama olasılıkları: şeritte ve özette yıldızların nereden kalktığı */
  const [before, setBefore] = useState<ReadonlyMap<string, number>>(new Map());

  /** Açılıştaki eşitleme sürüyor: başka cihazda az önce cevaplanan kartlar birazdan düşecek */
  const settling = status.state === 'senkron' && !status.lastSync;
  const [patient, setPatient] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setPatient(false), 1500);
    return () => clearTimeout(t);
  }, []);

  /** Aynı veriden aynı sıra çıksın diye tohum turun başında bir kez seçilir */
  const seed = useRef(Date.now() >>> 0);
  /** Sıra, eşitleme bitmeden önbellekten kuruldu */
  const early = useRef(false);
  const touched = useRef(false);

  useEffect(() => {
    // İlk indirme bitmeden sıra kurulmasın (önbellek boşken kartlar henüz gelmemiştir)
    if (!data?.states.length || loading || (settling && patient && !queue)) return;
    // Eşitleme sonradan bittiyse sıra yenilenir; kullanıcı karta dokunduysa elindeki kart değişmez
    if (queue && (settling || !early.current || touched.current)) return;
    early.current = settling;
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
        rng: mulberry32(seed.current),
        ...(routeDetail() === 'kisa' ? { limit: SHORT_TOUR } : {}),
      }),
    );
  }, [data, queue, loading, settling, patient]);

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
    const t = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(t);
  }, [toast]);

  const takeBack = () => {
    if (!undo) return;
    record(undo.event);
    setQueue(undo.queue);
    setIndex(undo.index);
    setRepeats(undo.repeats);
    setResults(undo.results);
    setResume(undo.answer ?? null);
    setRound((n) => n + 1);
    setUndo(null);
    setToast(null);
  };

  // Ctrl+Z ya da Z: son notu geri al. Yazı kutusunda yalnızca henüz bir şey yazılmadıysa
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Hiçbir öğeye odaklanmadan basılan tuş da karta dokunmaktır
      if (queue) touched.current = true;
      if (e.key.toLowerCase() !== 'z' || e.altKey || !undo) return;
      const t = e.target as HTMLElement;
      const writing = t.tagName === 'TEXTAREA' || t.tagName === 'INPUT';
      if (writing && (!(e.ctrlKey || e.metaKey) || t.dataset.untouched === undefined)) return;
      e.preventDefault();
      takeBack();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const finish = () => {
    void engine?.push();
    go('bugun');
  };

  if (data && !data.states.length && !loading) return <NoCards />;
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
          seed.current = Date.now() >>> 0;
          touched.current = false;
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
  /** Bilinemezse bu turda yeniden gelir mi? Düğmedeki söz tutulsun */
  const again =
    queue.length - index - 1 >= MIN_REQUEUE_GAP && (repeats[item.cardId] ?? 0) < MAX_REPEATS_PER_SESSION;

  /** Sıradaki karta geçer; oturum sürerken başka cihazda cevaplanmış olanlar yeniden sorulmaz */
  const advance = (q = queue) => {
    const at = new Date();
    let i = index + 1;
    while (i < q.length) {
      const s = data.byId.get(q[i].cardId);
      const again = q[i].cardId === item.cardId;
      if (again || (s && !s.suspended && (q[i].isNew ? s.isNew : isDue(s, at)))) break;
      i++;
    }
    setIndex(i);
  };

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
      setUndo({ event: { type: 'tekrar-iptal', eventId: saved.id }, label: `Son not: ${label}`, results, queue, index, repeats, answer: o });
    }
    setResume(null);
    let next = queue;
    setResults((r) => [...r, o]);
    if (o.rating === 1 && (repeats[o.cardId] ?? 0) < MAX_REPEATS_PER_SESSION) {
      next = requeue(queue, index, { ...item, isNew: false });
      setQueue(next);
      setRepeats((r) => ({ ...r, [o.cardId]: (r[o.cardId] ?? 0) + 1 }));
    }
    if (o.rating === 1 && o.confidence === 3 && !o.warned) setToast('Emin olduğun bir hataydı. Bu kart yarın da sorulacak.');
    advance(next);
  };

  return (
    <div className="session" onPointerDownCapture={() => (touched.current = true)}>
      <h1 className="sr-only">Çalışma</h1>
      <div className="session-top">
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          // Yarıda bırakılan oturumun da özeti var
          onClick={() => (results.length ? setIndex(queue.length) : finish())}
          aria-label="Oturumu bitir"
        >
          <IconX width={18} height={18} /> <span className="wide-label">Bitir</span>
        </button>
        <HorizonStrip queue={queue} index={index} before={before} results={results} data={data} />
        <span className="count">{queue.length - index} kaldı</span>
        {undo && (
          <button
            type="button"
            className="btn btn-ghost btn-sm undo"
            onClick={takeBack}
            title={`${undo.label}. Geri almak için tıkla ya da Ctrl+Z’ye bas.`}
            aria-label="Geri al"
          >
            <IconUndo width={18} height={18} /> <span className="wide-label">Geri al</span>
          </button>
        )}
      </div>

      {state ? (
        <CardRunner
          key={`${round}:${index}:${item.cardId}`}
          state={state}
          all={data.states}
          scheduler={data.scheduler}
          again={again}
          resume={resume?.cardId === item.cardId ? resume : null}
          onGrade={onGrade}
          onFlag={(note) => {
            record({ type: 'isaret', cardId: item.cardId, note });
            setToast('Teşekkürler. Claude Code’da /kart-duzelt ile düzeltilecek.');
          }}
          onSuspend={() => {
            record({ type: 'askiya-al', cardId: item.cardId });
            setUndo({
              event: { type: 'geri-al', cardId: item.cardId },
              label: 'Kart bir daha sorulmayacak',
              results,
              queue,
              index,
              repeats,
            });
            setToast('Bu kart artık sorulmayacak. “Geri al” ile vazgeçebilirsin.');
            advance();
          }}
        />
      ) : (
        <div className="study-card">
          <p>Bu kart artık destede yok.</p>
          <button type="button" className="btn" onClick={() => advance()}>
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
  again,
  resume,
  onGrade,
  onFlag,
  onSuspend,
}: {
  state: CardState;
  all: readonly CardState[];
  scheduler: FSRS;
  /** Bilinemezse bu turda yeniden sorulacak */
  again: boolean;
  resume: Outcome | null;
  onGrade: (o: Outcome) => void;
  onFlag: (note: string) => void;
  onSuspend: () => void;
}) {
  const { card } = state;
  // Kart ekrandayken başka cihazın cevabı gelirse soru ortasında merak sorusu güven sorusuna dönmesin
  const [isNew] = useState(resume ? resume.isNew : state.isNew);
  const isChoice = card.type === 'hangisi';
  const [step, setStep] = useState<'soru' | 'cevap'>(resume ? 'cevap' : 'soru');
  const [typed, setTyped] = useState(resume?.typed ?? '');
  const [wrote, setWrote] = useState(false);
  const [choice, setChoice] = useState<string | null>(resume && isChoice ? resume.typed : null);
  const [level, setLevel] = useState<Level | null>(resume?.curiosity ?? resume?.confidence ?? null);
  const [flagging, setFlagging] = useState(false);
  const [flagNote, setFlagNote] = useState('');
  const shownAt = useRef(Date.now() - (resume?.ms ?? 0));
  const armedAt = useRef(performance.now() + SETTLE_MS);
  // Hızlı tuş basışlarında ve çift dokunuşta adım/not iki kez işlenmesin
  const stepRef = useRef<'soru' | 'cevap'>(resume ? 'cevap' : 'soru');
  const gradedRef = useRef(false);
  const options = useMemo(() => (card.options ? shuffle(card.options) : []), [card.options]);
  /** Destedeki bütün cevaplar: “Manet” yazan, “Monet”i yanlış yazmış sayılmasın */
  const book = useMemo(() => answerBook(all.map((s) => s.card)), [all]);
  const narrow = useNarrow();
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
    : matchAnswer(typed, card.answer, card.accept, book);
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
    armedAt.current = performance.now() + SETTLE_MS;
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
      repeat: state.reviews.some((r) => studyDay(new Date(r.ts)) === studyDay(now)),
      warned: confidentMiss,
    });
  };

  const wrongChoice = isChoice && match !== 'tam';
  /** Bugün ikinci kez görülen kart nasıl bilinirse bilinsin aynı gün döner: tek düğme yeter */
  const oneHit = !!previews && previews[2].days === previews[4].days;
  const hitLabel = isNew || isChoice ? 'Biliyordum' : 'Hatırladım';
  const missLabel = wrongChoice ? 'Anladım, devam' : isChoice ? 'Şansa tuttu' : isNew ? 'Bilmiyordum' : 'Hatırlamadım';

  // Klavye: 1-3 güven/merak, cevaptan sonra 1-4 not
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('dialog[open]')) return; // görsel büyütülmüşken not verilmesin
      const n = Number(e.key);
      if (e.repeat || performance.now() < armedAt.current) return;
      if (stepRef.current === 'soru' && n >= 1 && n <= 3) {
        e.preventDefault(); // tuş, sonraki kartın kutusuna yazılmasın
        reveal(n as Level);
      } else if (stepRef.current === 'cevap' && n >= 1 && n <= 4) {
        e.preventDefault();
        grade(wrongChoice ? 1 : oneHit && n > 1 ? 3 : (n as Rating));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Basılan düğme kalkınca odak kaybolmasın: cevap açılınca cevaba, yeni kart gelince soruya geçer
  const questionId = useId();
  const promptId = useId();
  const box = useRef<HTMLElement>(null);
  const question = useRef<HTMLHeadingElement>(null);
  const answer = useRef<HTMLDivElement>(null);
  const why = useRef<HTMLParagraphElement>(null);
  const choices = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (step === 'cevap') {
      answer.current?.focus({ preventScroll: true });
      // Cevap ve “neden?”in başı kaydırmadan okunsun: basık ekranda ya da büyütülmüş yazıda soru en üste alınır
      const top = (el?: Element | null) => el?.getBoundingClientRect().top ?? 0;
      const floor = Math.min(top(box.current?.querySelector('.grade-bar')) || Infinity, window.innerHeight);
      if (top(question.current) < 0 || top(why.current) + WHY_LINES_PX > floor) question.current?.scrollIntoView();
    } else if (!box.current?.contains(document.activeElement)) question.current?.focus({ preventScroll: true });
  }, [step]);

  const levels = isNew ? CURIOSITY : CONFIDENCE;

  const miss = (
    <div className="grade-miss">
      <GradeButton
        v={1}
        label={missLabel}
        when={again ? 'birazdan yine' : 'sonraki turda'}
        suggested={suggested === 1}
        onGrade={grade}
      />
    </div>
  );

  const answered = step === 'cevap';
  const figure = card.image ? (
    <StudyFigure image={card.image} veiled={card.image.show !== 'soru' && !answered} hideCredit={!answered} />
  ) : null;

  return (
    <article
      ref={box}
      className={`study-card d-${card.domain}${figure ? ' with-figure' : ''}`}
      onClickCapture={(e) => {
        if (performance.now() >= armedAt.current) return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {figure}
      <div className="study-main">
        <p className="study-domain">
          <span className={`dot${isNew ? ' hollow' : ''}`} aria-hidden />
          {DOMAIN_LABELS[card.domain]}
          {isNew && <span className="muted">yeni kart</span>}
          {state.flag && <span className="serious">hatalı diye işaretledin</span>}
        </p>

        {!answered && card.context && <p className="context">{card.context}</p>}
        <h2 ref={question} id={questionId} tabIndex={-1} className={`question${step === 'cevap' ? ' small' : ''}`}>
          {card.question}
        </h2>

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
                  onChange={(e) => {
                    setTyped(e.target.value);
                    setWrote(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
                    // Rakamlar artık kutuya yazılmaz, güveni seçer; sekme de ilk düğmeden sürer
                    e.preventDefault();
                    choices.current?.focus({ preventScroll: true });
                  }}
                  rows={2}
                  placeholder={isNew ? 'Aklına ilk geleni yaz…' : 'Cevabı yaz ya da aklından söyle'}
                  // Klavyesi olan cihazda yazmaya hemen başlanır: ilk rakam (“1839”) not sayılmasın
                  autoFocus={window.matchMedia('(pointer: fine)').matches}
                  data-untouched={wrote ? undefined : ''}
                  aria-describedby={questionId}
                />
              </label>
            )}

            <div className="ask-bar">
              <span className="prompt-label" id={promptId}>
                {isNew ? 'Cevabı ne kadar merak ediyorsun?' : 'Ne kadar eminsin?'}
                <span className="muted"> Seçince cevap açılır.</span>
              </span>
              <div ref={choices} className="choices" role="group" aria-labelledby={promptId} tabIndex={-1}>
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
                  </button>
                ))}
              </div>
              {isChoice && !choice ? (
                <p className="muted small">Önce bir seçenek seç.</p>
              ) : (
                isNew && <p className="muted small">Önce tahmin et: yanılsan bile cevabı daha iyi hatırlarsın.</p>
              )}
            </div>
            {!isChoice && <p className="kbd-hint">Enter’a bas, sonra 1, 2 ya da 3 ile seç.</p>}
          </>
        )}

        {step === 'cevap' && (
          <>
            {isChoice ? (
              <div
                ref={answer}
                tabIndex={-1}
                className="options"
                role="group"
                aria-label={`Doğru cevap: ${card.answer}.${wrongChoice ? ` Senin seçimin: ${choice}.` : ''}`}
              >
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
                <div ref={answer} tabIndex={-1} className="answer">
                  <span className="sr-only">Doğru cevap: </span>
                  {card.answer}
                </div>
                <YourAnswer typed={typed} match={match} isNew={isNew} />
              </>
            )}

            {confidentMiss && (
              <div className="callout callout-warn" role="alert">
                <IconWarn />
                <span>
                  <strong>Emin olduğun bir hata.</strong> Böyle yanlışlar kolay düzelir, ama doğrusu pekişmezse eskisi geri
                  gelir. Açıklamayı oku; yarın yine soracağız.
                </span>
              </div>
            )}

            {/* Önce açıklama: telefonda not düğmelerinin üstünde, kaydırmadan okunsun. Bağlam zaten okunmuştu. */}
            <p ref={why} className="why-text">
              {card.why}
            </p>

            <Kunye card={card} all={all} />
            {card.context && <p className="context after">{card.context}</p>}

            {previews && (
              <div className="grade-bar">
                <div className={`grades${wrongChoice ? ' one' : ''}`}>
                  {/* Telefonda başparmağa yakın olan “hatırladım”dır; sekme sırası da görünen sırayı izler */}
                  {!narrow && miss}
                  {!wrongChoice && oneHit && (
                    <div className="grade-hits single">
                      <GradeButton
                        v={3}
                        label={hitLabel}
                        when={inDays(previews[3].days)}
                        suggested={suggested !== null && suggested > 1}
                        onGrade={grade}
                      />
                    </div>
                  )}
                  {!wrongChoice && !oneHit && (
                    <fieldset className="grade-hits">
                      <legend>{hitLabel}</legend>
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
                  {narrow && miss}
                </div>
              </div>
            )}
            {previews && !wrongChoice && <WhyInterval state={state} scheduler={scheduler} now={now} previews={previews} />}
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
      aria-label={`${label}, ${when} sorulur${suggested ? ', cevabına göre önerilen' : ''}`}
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
  return (
    <p className="yours">
      {isNew ? 'Tahminin' : 'Senin cevabın'}{' '}
      {match === 'tam' ? (
        <span className="good">
          <IconCheck width={16} height={16} aria-hidden /> eşleşiyor
        </span>
      ) : match === 'yakin' ? (
        <span className="near">çok yakın</span>
      ) : (
        <span className="serious">farklı</span>
      )}
      : <em>{typed}</em>
    </p>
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
        <h1>Şu an düşen yıldız yok</h1>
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
  const { data, now, status } = useApp();
  const [selected, setSelected] = useState<string | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus({ preventScroll: true }), []);
  const firstTry = new Map<string, Outcome>();
  for (const r of results) if (!firstTry.has(r.cardId)) firstTry.set(r.cardId, r);
  const tried = [...firstTry.values()].filter((r) => !r.isNew);
  // Bugün önceki bir turda da sorulan kart “ilk deneme” değildir
  const recalls = tried.filter((r) => !r.repeat);
  const ok = recalls.filter((r) => r.rating >= 2).length;
  const fresh = [...firstTry.values()].filter((r) => r.isNew).length;
  const confident = results.filter((r) => r.rating === 1 && r.confidence === 3);
  const studied = useMemo(() => new Set(results.map((r) => r.cardId)), [results]);
  // Oturumun bittiği an: az önce çalışılan kartların tazelenmiş hâli görünsün
  const at = useMemo(() => new Date(), []);
  const saved = tried.filter((r) => data && !isDue(data.byId.get(r.cardId)!, at)).length;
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
          <h1 ref={title} tabIndex={-1}>
            {sentence ? `${sentence}.` : 'Oturum bitti.'}
          </h1>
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
              <p className="muted">Yarın bir kez daha sorulacaklar: doğrusu pekişmezse eski yanlış geri gelir.</p>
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
          {status.stuck ? (
            <SyncTrouble />
          ) : (
            status.pending > 0 &&
            (status.state === 'cevrimdisi' || status.state === 'gecici') && (
              <p className="muted">
                {status.pending} kayıt bu cihazda bekliyor; bağlantı gelince kendiliğinden gönderilir.
                {status.noStorage && ' Bu tarayıcı veri saklayamadığı için o zamana kadar sekmeyi kapatma.'}
              </p>
            )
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
