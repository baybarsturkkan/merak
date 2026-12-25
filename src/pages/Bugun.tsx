import { useMemo, useState } from 'react';
import { useApp } from '../app/context';
import { bringIntoView, land } from '../app/focus';
import { go } from '../app/router';
import { dueLabel, num, pct } from '../app/format';
import { introducedToday, type CardState, type Derived } from '../lib/state';
import { isDue, recallNow, SHORT_TOUR, tourSize } from '../lib/srs';
import { daysAway, pendingReadings, seenToday, steadyRetention, streak, typicalSeconds } from '../lib/stats';
import { addDays } from '../lib/dates';
import { DOMAIN_LABELS, GUIDE_AREA_LABELS } from '../lib/schema';
import { suggestItem } from '../lib/guide';
import { Sky } from '../components/Sky';
import { StarCard } from '../components/StarCard';
import { NoCards } from '../components/NoCards';
import { SyncTrouble } from '../components/SyncTrouble';
import { isWide, useReducedMotion } from '../components/media';
import { IconArrow, IconBook, IconCompass, IconWarn } from '../components/Icons';
import { rememberArea } from './Rehber';

/** Kaydırıcının durakları (gün): yakın günler sık, uzaklar seyrek */
const HORIZON = [0, 1, 3, 7, 14, 30, 60, 90, 180, 365] as const;
const horizonLabel = (d: number) =>
  d === 0 ? 'bugün' : d === 365 ? '1 yıl sonra' : d >= 60 ? `${d / 30} ay sonra` : `${d} gün sonra`;

function average(xs: number[]): number | null {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

export function Bugun() {
  const { data, loading } = useApp();
  if (!data || loading) {
    return (
      <div className="page wide">
        <p className="cosmos-wait">Yıldızlar yörüngelerine oturuyor…</p>
      </div>
    );
  }
  if (!data.states.length) return <NoCards />;
  return <Home data={data} />;
}

function Home({ data }: { data: Derived }) {
  const { now, problems, guides, status, wrongClock } = useApp();
  const [selected, setSelected] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [diving, setDiving] = useState(false);
  const reduced = useReducedMotion();

  const active = data.states.filter((s) => !s.suspended);
  const learned = active.filter((s) => !s.isNew);
  const due = active.filter((s) => isDue(s, now));
  const newLeft = Math.max(0, data.settings.newPerDay - introducedToday(data.reviews, now));
  const fresh = Math.min(newLeft, active.length - learned.length);
  // Uzun aradan sonra yığılan tekrarlar turlara bölünür
  const pace = typicalSeconds(data.reviews);
  const plan = (limit?: number) => {
    const t = tourSize(due.length, fresh, limit);
    const minutes = Math.max(1, Math.round((t.reviews * pace.tekrar + t.fresh * pace.yeni) / 60));
    return { ...t, total: t.reviews + t.fresh, minutes, detail: limit ? 'kisa' : undefined };
  };
  const long = plan();
  const short = plan(SHORT_TOUR);
  /** Uzun aradan dönene, o gün boyunca, önce kısa tur önerilir; öbürü bir dokunuş uzakta */
  const away = daysAway(data.reviews, now);
  const seen = seenToday(data.reviews, now);
  const back = away >= 10;
  const choice = long.total >= SHORT_TOUR * 1.5;
  const tour = choice && back ? short : long;
  const other = choice ? (back ? long : short) : null;
  const { total, minutes } = tour;
  const next = learned
    .filter((s) => !isDue(s, now))
    .sort((a, b) => a.fsrs.due.getTime() - b.fsrs.due.getTime())[0];

  const at = useMemo(() => (step === 0 ? now : addDays(now, HORIZON[step])), [now, step]);
  const recallToday = average(learned.map((s) => recallNow(s, data.scheduler, now)));
  const recallThen = average(learned.map((s) => recallNow(s, data.scheduler, at)));

  const retention = steadyRetention(data.reviews, now);
  const days = streak(data.reviews, now);
  const flagged = data.states.filter((s) => s.flag).length;
  const star = selected ? data.byId.get(selected) : undefined;

  const headline =
    learned.length === 0
      ? 'Gökyüzün boş. İlk yıldızını doğur.'
      : due.length > 0
        ? `${num(due.length)} yıldızın karadeliğe düşüyor.`
        : fresh > 0
          ? `Hepsi güvende. ${num(fresh)} yeni yıldız doğabilir.`
          : 'Yıldızların bugün güvende.';
  const what =
    due.length === 0
      ? `${num(tour.fresh)} yeni kart`
      : tour.fresh > 0
        ? `${num(tour.fresh)} yeni yıldız da sırada: toplam ${num(total)} kart`
        : `${num(total)} kart`;
  const sub =
    total === 0
      ? `${next ? `Sıradaki tekrar ${dueLabel(next.fsrs.due, now)}. ` : ''}Bu arada bir oyun oyna ya da bir şey oku.`
      : back && due.length > 0
        ? seen > 0
          ? `${num(away)} günlük aradan sonra bugün ${num(seen)} kart gördün. ${num(total)} kartla sürdür, yaklaşık ${minutes} dakika; en çok unutulanlar önce gelir.`
          : `${num(away)} gün ara verdin, hiçbiri silinmedi. ${num(total)} kartla başla, yaklaşık ${minutes} dakika; en çok unutulanlar önce gelir.`
        : due.length > tour.reviews
          ? `Bu tur ${tour.reviews} kart, yaklaşık ${minutes} dakika. Gerisi bekler; önce unutulmaya en yakın olanlar gelir.`
          : `${what}, yaklaşık ${minutes} dakika; istediğin yerde bırakabilirsin.`;

  /** Karadeliğe dalış: sahne büyür, kararır, oturum açılır */
  const enter = (detail = tour.detail) => {
    const open = () => (total > 0 ? go('calis', detail) : go('oyun'));
    if (reduced) return open();
    setDiving(true);
    window.setTimeout(open, 620);
  };

  return (
    <div className="page wide home">
      <SyncTrouble />
      <section className={`cosmos space${diving ? ' diving' : ''}`}>
        <header className="home-head">
          <h1>{headline}</h1>
          <p>{sub}</p>
          {other && (
            <button type="button" className="btn btn-sm" onClick={() => enter(other.detail ?? '')} disabled={diving}>
              {other.detail ? 'Kısa tur' : 'Uzun tur'}: {num(other.total)} kart, yaklaşık {other.minutes} dakika
            </button>
          )}
        </header>

        <Sky
          states={data.states}
          scheduler={data.scheduler}
          at={at}
          selected={selected}
          onSelect={setSelected}
        >
          <button type="button" className="hub" onClick={() => enter()} disabled={diving}>
            <strong>{total > 0 ? num(total) : '✓'}</strong>
            <span>{total > 0 ? 'Çalış' : 'Oyna'}</span>
          </button>
        </Sky>

        <div className="cosmos-note">
          {star ? (
            <StarCard
              state={star}
              recall={recallNow(star, data.scheduler, at)}
              target={data.settings.retention}
              due={isDue(star, at)}
              now={now}
              onClose={() => setSelected(null)}
            />
          ) : (
            <p>
              Ortadaki karadelik unutmak. Her yıldız bir kart; hatırlama olasılığın düştükçe içeri kayar. Kesikli çizgiyi
              geçenin tekrar vakti gelmiştir.
            </p>
          )}
        </div>

        {learned.length > 0 && (
          <div className="forecast">
            <label htmlFor="ufuk">
              Hiç çalışmazsan, <strong>{horizonLabel(HORIZON[step])}</strong>
            </label>
            <input
              id="ufuk"
              type="range"
              min={0}
              max={HORIZON.length - 1}
              value={step}
              onChange={(e) => setStep(Number(e.target.value))}
              aria-valuetext={`${horizonLabel(HORIZON[step])}, ortalama hatırlama ${pct(recallThen)}`}
            />
            <p>
              Ortalama hatırlama olasılığın {pct(recallToday)}
              {step > 0 && (
                <>
                  {' '}
                  iken <strong>{pct(recallThen)}</strong> olur
                </>
              )}
              .
            </p>
          </div>
        )}

        {learned.length > 0 && (
          <div className="home-facts">
            <p>
              {num(active.length)} yıldızdan {num(learned.length)} tanesi doğdu.
              {retention.n >= 10
                ? ` Sorulduğunda ${pct(retention.rate)} oranında hatırlıyorsun.`
                : retention.n > 0 && ` Şimdiye kadar ${num(retention.n)} soruda ${num(retention.success)} kez hatırladın.`}
              {days > 1 && ` ${num(days)} gündür çalışıyorsun.`} <a href="#/istatistik">Ayrıntılı sonuçlar</a>
            </p>
          </div>
        )}
      </section>

      <Fading states={due} data={data} now={now} onPick={setSelected} />

      <ReadingRow data={data} guides={guides} />

      {flagged > 0 && (
        <div className="callout callout-warn">
          <IconWarn />
          <span>
            {flagged} kart hatalı işaretli. Claude Code’da <code>/kart-duzelt</code> ile düzeltilebilir.
          </span>
        </div>
      )}

      {wrongClock && (
        <div className="callout callout-warn">
          <IconWarn />
          <span>
            Bu cihazın saati yanlış görünüyor. Tekrar günleri saate göre hesaplanır; cihazın tarih ve saat ayarını
            otomatik yap.
          </span>
        </div>
      )}

      {status.noStorage && (
        <div className="callout callout-warn">
          <IconWarn />
          <span>
            Bu tarayıcı veri saklamana izin vermiyor (gizli sekme ya da dolu depolama). Cevapların GitHub’a gider, ama
            internetsizken verdiklerin sekme kapanınca kaybolur.
          </span>
        </div>
      )}

      {problems.length > 0 && (
        <details className="callout callout-warn">
          <summary>{problems.length} veri satırı okunamadı</summary>
          <ul className="plain">
            {problems.slice(0, 10).map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        </details>
      )}

      <details className="why-app">
        <summary>Bu uygulama neden böyle çalışıyor?</summary>
        <ul className="plain">
          <li>
            <strong>Kendini sınamak</strong> yeniden okumaktan daha kalıcı. Bu yüzden cevap görünmeden önce yazıyor ya da
            aklından söylüyorsun.
          </li>
          <li>
            <strong>Aralıklı tekrar (FSRS)</strong> kartı, hatırlama olasılığın hedefe inince getirir. Yıldızın karadeliğe
            uzaklığı bu hesabın kendisidir. Bildiğin kartlar silinmez, seyrekleşir.
          </li>
          <li>
            <strong>En kısa ara bir gündür.</strong> Tekrarları günlere yaymak, bir güne yığmaktan daha kalıcı. Bilemediğin
            kart o oturumda bir kez daha gelir, sonra ertesi güne kalır.
          </li>
          <li>
            <strong>Önce tahmin etmek</strong>, yanılsan bile, sorulan bilgiyi daha iyi hatırlatır.
          </li>
          <li>
            <strong>Emin olduğun hatalar</strong> iyi düzelir, ama doğrusu pekişmezse eski yanlış geri gelir. Bu yüzden
            güvenini soruyor, o kartları ertesi gün yeniden yokluyoruz.
          </li>
          <li>
            <strong>Benzer seçenekleri elemek</strong> yanlışların neden yanlış olduğunu da hatırlatır; “hangisi?” kartları
            bunun için. Alanların karışık gelmesi ise yalnızca çeşitlilik katar.
          </li>
          <li>
            <strong>Merak ettiğin sorunun cevabı</strong> daha iyi akılda kalır. Merak ettiğin alanlardan daha çok yeni kart
            gelir, ama genişlik için diğer alanlar da karışır.
          </li>
          <li>
            <strong>Yeni kartların zorluğu</strong> sana göre ayarlanır: zaten bildiklerin azalır, şaşırtanlar çoğalır.
          </li>
        </ul>
        <p>
          <a href="#/dayanak">Her kuralın kaynağı, kanıtının gücü ve sınırı</a>
        </p>
      </details>
    </div>
  );
}

/** Sönmek üzere olanların görselleri: cevap değil, ipucu */
function Fading({
  states,
  data,
  now,
  onPick,
}: {
  states: CardState[];
  data: Derived;
  now: Date;
  onPick: (id: string) => void;
}) {
  const list = states
    .filter((s) => s.card.image)
    .map((s) => ({ s, recall: recallNow(s, data.scheduler, now) }))
    .sort((a, b) => a.recall - b.recall)
    .slice(0, 12);
  if (list.length < 2) return null;
  return (
    <section className="fading">
      <h2>Bunları hâlâ hatırlıyor musun?</h2>
      <ul>
        {list.map(({ s, recall }) => (
          <li key={s.card.id}>
            <button
              type="button"
              onClick={() => {
                onPick(s.card.id);
                // Yıldızla künyesi birlikte görünsün: dar ekranda künye gökyüzünün altındadır
                const wide = isWide();
                requestAnimationFrame(() => {
                  const card = document.querySelector<HTMLElement>('.star-card');
                  if (card) land(card);
                  bringIntoView(wide ? document.querySelector('.cosmos') : card, wide ? 'center' : 'end');
                });
              }}
              // Görselin açıklaması çoğu kartta cevabı söyler: düğmenin adı sorudur
              aria-label={`${DOMAIN_LABELS[s.card.domain]}: ${s.card.question} Hatırlama olasılığı ${pct(recall)}.`}
            >
              <img
                src={s.card.image!.src}
                alt=""
                loading="lazy"
                crossOrigin="anonymous"
                referrerPolicy="no-referrer"
                style={{ filter: `saturate(${0.25 + recall * 0.75}) brightness(${0.55 + recall * 0.45})` }}
              />
              <span>{pct(recall)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ReadingRow({ data, guides }: { data: Derived; guides: ReturnType<typeof useApp>['guides'] }) {
  const pending = pendingReadings(data.readings).length;
  const suggestion = suggestItem(guides, data.readings, data.domainInterest);
  return (
    <section className="reading-row">
      <div>
        <h2>Okuduklarından yıldız yap</h2>
        <p>
          {pending > 0 ? (
            <>
              {pending} okuma kart bekliyor. Bilgisayarda Claude Code’a <code>/okuma</code> yaz; her birinden 2–3 kart
              çıkar.
            </>
          ) : (
            'Genel kültürü en çok artıran şey ne kadar okuduğun. Okuduğunu ekle, ondan kart çıksın.'
          )}
        </p>
        <button type="button" className="btn" onClick={() => go('okuma')}>
          <IconBook width={18} height={18} /> Okuma ekle
        </button>
      </div>
      {suggestion && (
        <a className="suggest" href="#/rehber" onClick={() => rememberArea(suggestion.guide.area)}>
          <IconCompass />
          <span>
            <span className="muted">
              {suggestion.guide.area === 'genel'
                ? 'Genel rehberden sana uygun:'
                : `${GUIDE_AREA_LABELS[suggestion.guide.area]} rehberinden sana uygun:`}
            </span>
            <strong>{suggestion.item.title}</strong>
            {suggestion.item.author && <span className="muted">{suggestion.item.author}</span>}
          </span>
          <IconArrow />
        </a>
      )}
    </section>
  );
}
