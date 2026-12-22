import { useApp } from '../app/context';
import { num, pct } from '../app/format';
import { DOMAIN_LABELS } from '../lib/schema';
import {
  activeDays,
  calibration,
  confidentErrors,
  domainBreakdown,
  forecast,
  modelCheck,
  readingsPerWeek,
  reviewsPerDay,
  streak,
  trueRetention,
} from '../lib/stats';
import { addDays, shortDate } from '../lib/dates';
import { ColumnChart, HBars } from '../components/Charts';

const CONF_LABEL = { 1: 'Tahmin', 2: 'Sanırım', 3: 'Eminim' } as const;

export function Istatistik() {
  const { data, now } = useApp();
  if (!data) return null;

  const r30 = trueRetention(data.reviews, addDays(now, -30));
  const r7 = trueRetention(data.reviews, addDays(now, -7));
  const cal = calibration(data.reviews);
  const domains = domainBreakdown(data, now);
  const fc = forecast(data.states, now);
  const perDay = reviewsPerDay(data.reviews, now);
  const weeks = readingsPerWeek(data.readings, now);
  const errors = confidentErrors(data.reviews, 12);
  const mature = domains.reduce((a, d) => a + d.olgun, 0);
  const total = data.states.length;
  const sure = cal[2];
  const days = streak(data.reviews, now);
  const model = modelCheck(data.states, data.scheduler);

  return (
    <div className="page">
      <div className="page-head">
        <h1>İstatistik</h1>
        <p>“Biliyorum” hissi güvenilmez. Burada hissin değil, gerçek sonucun var.</p>
      </div>

      <div className="grid-4">
        <div className="tile">
          <span className="label">Gerçek hatırlama</span>
          <span className="value">{pct(r30.rate)}</span>
          <span className="note">
            30 gün · {num(r30.n)} deneme · hedef {pct(data.settings.retention)}
          </span>
        </div>
        <div className="tile">
          <span className="label">Son 7 gün</span>
          <span className="value">{pct(r7.rate)}</span>
          <span className="note">{num(r7.n)} deneme</span>
        </div>
        <div className="tile">
          <span className="label">{days > 1 ? 'Seri' : 'Çalışılan gün'}</span>
          <span className="value">{days > 1 ? days : activeDays(data.reviews, now)}</span>
          <span className="note">{days > 1 ? 'gün · tek boş gün bozmaz' : 'son 30 günde'}</span>
        </div>
        <div className="tile">
          <span className="label">Olgun kart</span>
          <span className="value">{num(mature)}</span>
          <span className="note">/ {num(total)} · en az 21 gün dayanır</span>
        </div>
      </div>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Ne kadar emin olduğun, ne kadar bildiğin</h2>
            <p>Cevaptan önce verdiğin güvene göre gerçekte doğru çıkma oranın</p>
          </div>
        </div>
        {cal.every((c) => c.n === 0) ? (
          <p className="muted">Tekrar kartlarında güvenini seçtikçe burası dolacak.</p>
        ) : (
          <>
            <ColumnChart
              label="Güven düzeyine göre doğruluk"
              height={170}
              max={1}
              format={(v) => pct(v)}
              tableHead={['Güven', 'Doğru']}
              data={cal.map((c) => ({
                label: CONF_LABEL[c.confidence],
                value: c.rate ?? 0,
                showValue: c.n > 0,
                dim: c.n === 0,
                tooltip: c.n ? `${CONF_LABEL[c.confidence]}: ${pct(c.rate)} doğru (${c.success}/${c.n})` : 'veri yok',
              }))}
            />
            {sure.n > 0 && (
              <p className="sub" style={{ marginTop: 10 }}>
                “Eminim” dediğinde {pct(sure.rate)} doğru çıkıyorsun
                {sure.rate !== null && sure.rate < 0.9
                  ? '. Emin olup yanıldıkların aşağıda; ertesi gün yeniden soruluyorlar.'
                  : '.'}
              </p>
            )}
          </>
        )}
      </section>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Hesap seni tutuyor mu?</h2>
            <p>Süreler bir tahmine dayanır. Tahmin ettiği hatırlama ile gerçekte olan yakınsa süreler sana uygundur.</p>
          </div>
        </div>
        {model ? (
          <>
            <HBars
              rows={[
                { key: 'beklenen', label: 'Beklenen', value: model.expected, valueText: pct(model.expected) },
                { key: 'gercek', label: 'Gerçekte', value: model.actual, valueText: pct(model.actual) },
              ]}
            />
            <p className="sub" style={{ marginTop: 12 }}>
              {model.n < 50
                ? `Şimdilik ${num(model.n)} deneme var; güvenilir bir karşılaştırma için en az 50 gerekir.`
                : model.actual > model.expected + 0.05
                  ? 'Beklenenden iyi hatırlıyorsun. Tekrarlar sık gelirse Ayarlar’da hedef oranı düşürebilirsin.'
                  : model.actual < model.expected - 0.05
                    ? 'Beklenenden çok unutuyorsun. Ayarlar’da hedef oranı bir basamak yükseltmek araları kısaltır.'
                    : 'Tahmin gerçeğe yakın; süreler hafızana uyuyor.'}
            </p>
          </>
        ) : (
          <p className="muted">Bir kartı başka bir gün yeniden gördüğünde burası dolmaya başlayacak.</p>
        )}
      </section>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Alanlara göre hatırlama</h2>
            <p>Son 30 gün · dikey çizgi hedef {pct(data.settings.retention)}</p>
          </div>
        </div>
        {domains.every((d) => d.recall30.n === 0) ? (
          <p className="muted">Tekrar yaptıkça her alandaki gerçek hatırlama oranın burada görünecek.</p>
        ) : (
        <HBars
          target={data.settings.retention}
          rows={domains.map((d) => ({
            key: d.domain,
            label: DOMAIN_LABELS[d.domain],
            value: d.recall30.rate,
            valueText: d.recall30.n ? pct(d.recall30.rate) : '—',
            title: `${DOMAIN_LABELS[d.domain]}: ${d.recall30.n} deneme · ${d.total} kart (${d.yeni} yeni, ${d.olgun} olgun)${
              d.curiosity ? ` · merak ${d.curiosity.toFixed(1).replace('.', ',')}/3` : ''
            }`,
          }))}
        />
        )}
      </section>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Merak haritası</h2>
            <p>Yeni kartlarda verdiğin merak puanlarının ortalaması. Yeni kartlar bu sıraya göre ağırlıklı seçilir.</p>
          </div>
        </div>
        {domains.every((d) => d.curiosity === undefined) ? (
          <p className="muted">Yeni kartlarda merak puanı verdikçe burası dolacak.</p>
        ) : (
          <HBars
            emptyText="henüz yok"
            tone="spark"
            rows={[...domains]
              .sort((a, b) => (b.curiosity ?? 0) - (a.curiosity ?? 0))
              .map((d) => ({
                key: d.domain,
                label: DOMAIN_LABELS[d.domain],
                value: d.curiosity === undefined ? null : (d.curiosity - 1) / 2,
                valueText: d.curiosity === undefined ? '—' : `${d.curiosity.toFixed(1).replace('.', ',')}/3`,
              }))}
          />
        )}
      </section>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Önümüzdeki 14 gün</h2>
            <p>Günlere göre vadesi gelecek tekrar sayısı</p>
          </div>
        </div>
        <ColumnChart
          label="Önümüzdeki 14 günün tekrar sayısı"
          tableHead={['Gün', 'Kart']}
          data={fc.map((d, i) => ({
            label: i === 0 ? 'Bugün' : i === 1 ? 'Yarın' : shortDate(d.date),
            value: d.count,
            showValue: false,
            tooltip: `${i === 0 ? 'Bugün (gecikmişler dahil)' : shortDate(d.date)}: ${d.count} kart`,
          }))}
        />
      </section>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Son 14 gün</h2>
            <p>Günlük tekrar sayısı</p>
          </div>
        </div>
        <ColumnChart
          label="Son 14 günün tekrar sayısı"
          tableHead={['Gün', 'Tekrar']}
          data={perDay.map((d, i) => ({
            label: i === perDay.length - 1 ? 'Bugün' : shortDate(d.date),
            value: d.count,
            showValue: i === perDay.length - 1 && d.count > 0,
            tooltip: `${shortDate(d.date)}: ${d.count} tekrar`,
          }))}
        />
      </section>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Haftalık okuma</h2>
            <p>Son 8 hafta · hedef haftada {data.settings.weeklyReadingGoal}</p>
          </div>
        </div>
        <ColumnChart
          label="Son 8 haftanın okuma sayısı"
          tableHead={['Hafta', 'Okuma']}
          data={weeks.map((w, i) => ({
            label: i === weeks.length - 1 ? 'Bu hafta' : shortDate(w.start),
            value: w.count,
            showValue: w.count > 0,
            tooltip: `${shortDate(w.start)} haftası: ${w.count} okuma`,
          }))}
        />
      </section>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Emin olup yanıldıkların</h2>
            <p>“Eminim” deyip bilemediğin kartlar. Doğrusu pekişmezse eski yanlış geri gelir; ertesi gün yoklanırlar.</p>
          </div>
        </div>
        {errors.length === 0 ? (
          <p className="muted">Henüz yok.</p>
        ) : (
          <div className="list">
            {errors.map((e) => {
              const c = data.byId.get(e.cardId)?.card;
              if (!c) return null;
              return (
                <div key={e.id} className="list-item">
                  <div className="item-title">{c.question}</div>
                  <div className="small" style={{ marginTop: 4 }}>
                    <span className="muted">Doğrusu: </span>
                    <strong>{c.answer}</strong>
                    {e.typed && <span className="muted"> · senin cevabın: {e.typed}</span>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
