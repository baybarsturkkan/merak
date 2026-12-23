import { EVIDENCE, sourceUrl, type Strength } from '../lib/evidence';
import { Page, Part } from '../components/Page';

const GROUPS: Array<{ strength: Strength; title: string; note: string }> = [
  {
    strength: 'saglam',
    title: 'Sağlam kanıtı olanlar',
    note: 'Birçok deneyde tekrarlanmış ya da birleşik çözümlemeyle ölçülmüş, uygulamanın yaptığını doğrudan sınayan bulgular.',
  },
  {
    strength: 'sinirli',
    title: 'Kanıtı sınırlı olanlar',
    note: 'Arkasında araştırma var, ama az sayıda, tartışmalı ya da uygulamanın yaptığından biraz farklı bir şeyi ölçüyor.',
  },
  {
    strength: 'secim',
    title: 'Bizim seçimlerimiz',
    note: 'Bir karar vermek gerekiyordu ve araştırma tam sayıyı söylemiyordu. Değiştirilirse bilime aykırı olmaz.',
  },
];

export function Dayanak() {
  return (
    <Page
      title="Bilimsel dayanak"
      lead={
        <>
          <p className="lead">Uygulamadaki her kural neye dayanıyor, kanıtı ne kadar güçlü ve neyi göstermiyor?</p>
          <p>
            Ayraç içindeki sayılar etkinin büyüklüğü: 0,2 küçük, 0,5 orta, 0,8 büyük sayılır; eksi değer zarar demektir.
            Kaynaklar 2026 Aralık’ta tek tek gözden geçirildi; çoğunun özeti, birkaçının tam metni okundu.
          </p>
        </>
      }
    >
      {GROUPS.map((g) => (
        <Part key={g.strength} title={g.title} note={<p>{g.note}</p>}>
          <ul className="basis">
            {EVIDENCE.filter((e) => e.strength === g.strength).map((e) => (
              <li key={e.id}>
                <h3>{e.rule}</h3>
                <p>{e.finding}</p>
                {e.limit && <p className="muted">Sınırı: {e.limit}</p>}
                {e.sources.length > 0 && (
                  <p className="small">
                    {e.sources.map((s, i) => (
                      <span key={s.ref}>
                        {i > 0 && ', '}
                        <a href={sourceUrl(s)} target="_blank" rel="noreferrer noopener">
                          {s.label}
                        </a>
                      </span>
                    ))}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </Part>
      ))}
    </Page>
  );
}
