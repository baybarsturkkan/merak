/**
 * Uygulamanın her kuralı neye dayanıyor? “Bilimsel dayanak” sayfası bu listeden kurulur.
 *
 * Kural değiştirirken burayı da güncelle. Kaynağı özgün makaleden doğrula; araştırmanın ölçtüğü ile
 * uygulamanın yaptığı aynı şey değilse bunu `limit` alanında söyle.
 */
export type Strength = 'saglam' | 'sinirli' | 'secim';

export interface Source {
  label: string;
  /** DOI ya da tam adres */
  ref: string;
}

export interface Evidence {
  id: string;
  strength: Strength;
  /** Uygulama ne yapıyor */
  rule: string;
  /** Araştırma ne buldu; tasarım seçimlerinde neden böyle seçtik */
  finding: string;
  /** Bulgunun söylemediği şey */
  limit?: string;
  sources: Source[];
}

export const sourceUrl = (s: Source): string => (s.ref.startsWith('http') ? s.ref : `https://doi.org/${s.ref}`);

export const EVIDENCE: Evidence[] = [
  {
    id: 'hatirlama',
    strength: 'saglam',
    rule: 'Cevabı görmeden önce hatırlamaya çalışıyorsun',
    finding:
      'Kendini sınamak, yeniden okumaktan daha kalıcı (0,51). Sınıflarda yapılan 222 çalışmanın ortalaması da aynı yerde (0,50). Fark, sınamadan bir ile altı gün sonra en büyük.',
    limit:
      'Etki orta büyüklükte, mucize değil. Cevabı içinden söylemek laboratuvarda yazmak kadar işe yaradı; ama kendini kandırmak kolaysa yaz.',
    sources: [
      { label: 'Yang ve ark., 2021', ref: '10.1037/bul0000309' },
      { label: 'Adesope ve ark., 2017', ref: '10.3102/0034654316689306' },
      { label: 'Smith ve ark., 2013', ref: '10.1037/a0033569' },
    ],
  },
  {
    id: 'aralik',
    strength: 'saglam',
    rule: 'Tekrarlar günlere, haftalara ve aylara yayılıyor',
    finding:
      'Aynı sayıda tekrarı zamana yaymak, bir araya yığmaktan belirgin biçimde iyi (0,74). En uygun ara, bilgiyi ne kadar saklamak istediğinle birlikte uzuyor: bir hafta için sürenin yüzde 20–40’ı, bir yıl için yüzde 5–10’u.',
    limit:
      'Araların giderek açılması tek başına üstünlük sağlamıyor. Burada açılıyorlar, çünkü güçlenen bir bilgiyi daha seyrek sormak yetiyor.',
    sources: [
      { label: 'Cepeda ve ark., 2006', ref: '10.1037/0033-2909.132.3.354' },
      { label: 'Cepeda ve ark., 2008', ref: '10.1111/j.1467-9280.2008.02209.x' },
      { label: 'Latimier ve ark., 2021', ref: '10.1007/s10648-020-09572-8' },
    ],
  },
  {
    id: 'atma',
    strength: 'saglam',
    rule: 'Bildiğin kart desteden atılmıyor, seyrekleşiyor',
    finding:
      'Bir kez bilinen kelimeyi sınamadan çıkarmak, sonraki hatırlamayı çok düşürdü; onu yeniden okumaya devam etmek de bunu telafi etmedi. Öğrenenler bu farkı kendileri göremedi.',
    limit: 'Kartları kendileri ayıklayan öğrencilerde zarar küçük ama tutarlıydı.',
    sources: [
      { label: 'Karpicke ve Roediger, 2008', ref: '10.1126/science.1152408' },
      { label: 'Kornell ve Bjork, 2008', ref: '10.1080/09658210701763899' },
    ],
  },
  {
    id: 'tahmin',
    strength: 'saglam',
    rule: 'Yeni kartta önce tahmin ediyorsun',
    finding: 'Öğrenmeden önce tahmin etmek, tahmin yanlış olsa bile sorulan bilgiyi daha iyi hatırlatıyor (0,54).',
    limit: 'Yalnızca sorulan bilgi için geçerli; aynı konudaki başka bilgilere yayılmıyor (0,04). Doğru cevabı görmen de şart.',
    sources: [{ label: 'St. Hilaire ve ark., 2024', ref: '10.3758/s13423-023-02353-8' }],
  },
  {
    id: 'bir-gun',
    strength: 'sinirli',
    rule: 'En kısa ara bir gün; bilemediğin kart o gün bir kez bilinene kadar dönüyor',
    finding:
      'İlk gün aynı kartı defalarca bilmenin getirisi, sonraki günlerdeki tekrarlardan sonra kayboluyor. İki çalışma arasına uyku girince yeniden öğrenmek daha hızlı, unutmak daha yavaş oldu.',
    limit:
      'Uyku deneyi 40 kişiyle yapıldı; asıl dayanak tekrarları günlere yaymak. İlk gün üç kez bilmeyi öneren bir çalışma da var.',
    sources: [
      { label: 'Vaughn ve ark., 2016', ref: '10.3758/s13421-016-0606-y' },
      { label: 'Mazza ve ark., 2016', ref: '10.1177/0956797616659930' },
      { label: 'Rawson ve Dunlosky, 2011', ref: '10.1037/a0023956' },
    ],
  },
  {
    id: 'fsrs',
    strength: 'sinirli',
    rule: 'Kartın hangi gün geleceğini FSRS-6 hesaplıyor',
    finding:
      'Yaklaşık 10 bin kişinin 350 milyon tekrarında, ne zaman unutulacağını eski yöntemlerden daha iyi tahmin etti.',
    limit:
      'Bu, tahminin sınavı; daha çok öğrettiğini gösteren rastgele atamalı bir deney değil. Ortalamada isabetli, tek bir kartta orta düzeyde. Katsayılar da senin değil, ortalama kullanıcının; sana uyup uymadığını İstatistik gösterir.',
    sources: [{ label: 'FSRS karşılaştırma verisi', ref: 'https://github.com/open-spaced-repetition/srs-benchmark' }],
  },
  {
    id: 'hedef',
    strength: 'sinirli',
    rule: 'Kart, hatırlama olasılığı yüzde 90’a inince geliyor',
    finding:
      'Kartları yüzde 86 ya da 94 olasılıkta sormak, 40’ta (çok zor) ya da 98’de (çok kolay) sormaktan daha iyi hatırlattı. Çok beklemek zaman yitiriyor, çok erken sormak az şey katıyor.',
    limit: 'Tek bir deney: kelime çiftleri, üç gün sonra sınav. Yüzde 85 ile 95 arasında kesin bir en iyi yok.',
    sources: [{ label: 'Eglington ve Pavlik, 2020', ref: '10.1038/s41539-020-00074-4' }],
  },
  {
    id: 'emin-hata',
    strength: 'sinirli',
    rule: 'Emin olup yanıldığın kart ertesi gün yoklanıyor',
    finding: 'Emin olunan yanlışlar kolay düzeliyor, ama bir hafta sonra doğrusu unutulduysa eski yanlış geri geliyor.',
    limit:
      'Neden kolay düzeldiği tartışmalı: şaşırmak bir açıklama, doğruyu zaten yarı biliyor olmak bir başkası. “Ertesi gün” bizim seçimimiz.',
    sources: [
      { label: 'Butterfield ve Metcalfe, 2001', ref: '10.1037//0278-7393.27.6.1491' },
      { label: 'Butler ve ark., 2011', ref: '10.3758/s13423-011-0173-y' },
      { label: 'Metcalfe ve Finn, 2011', ref: '10.1037/a0021962' },
    ],
  },
  {
    id: 'hangisi',
    strength: 'sinirli',
    rule: '“Hangisi?” kartları birbirine benzeyen seçenekler sunuyor',
    finding:
      'Seçenekler inandırıcıysa elemek için yanlışların neden yanlış olduğunu da hatırlıyorsun. Benzer türleri karışık çalışmak da ayırt etmeyi güçlendiriyor (0,42).',
    limit:
      'Karışık çalışmak resimlerde çok (0,67), kelimelerde ters (−0,39) etki yaptı. Alakasız alanları karıştırmanın hafızaya katkısı gösterilmedi; kartların alan alan karışması yalnızca çeşitlilik için.',
    sources: [
      { label: 'Little ve ark., 2012', ref: '10.1177/0956797612443370' },
      { label: 'Butler ve Roediger, 2008', ref: '10.3758/mc.36.3.604' },
      { label: 'Brunmair ve Richter, 2019', ref: '10.1037/bul0000209' },
    ],
  },
  {
    id: 'neden',
    strength: 'sinirli',
    rule: 'Cevaptan sonra “neden?” açıklaması geliyor',
    finding:
      'Doğru cevabın yanında açıklama da görmek, bilgiyi yeni bir soruda kullanmayı kolaylaştırıyor. Aynı soru yeniden sorulduğunda ise cevabı görmek tek başına yetiyor.',
    limit: 'Nedenini kendin düşünmek ayrı bir yöntem; hazır açıklamayı okumak onun yerini tutmaz.',
    sources: [{ label: 'Butler ve ark., 2013', ref: '10.1037/a0031026' }],
  },
  {
    id: 'merak',
    strength: 'sinirli',
    rule: 'Merak ettiğin alanlardan daha çok yeni kart geliyor',
    finding: '47 çalışmanın birleşiminde, merak edilen sorunun cevabı daha iyi hatırlandı (0,44).',
    limit:
      'Araştırmalar tek tek soruları ölçtü; bunu alanlara genişletmek bizim çıkarımımız. Merak, o sırada görülen ilgisiz bilgiye pek yaramıyor (0,13), bir deneyde ona zarar bile verdi.',
    sources: [
      { label: 'Radhakrishna ve Padakannaya, 2026', ref: '10.3758/s13423-025-02800-8' },
      { label: 'Keller ve ark., 2024', ref: '10.1038/s41539-024-00234-w' },
    ],
  },
  {
    id: 'okuma',
    strength: 'sinirli',
    rule: 'Okuma günlüğü tutuyorsun',
    finding:
      '268 üniversiteli arasında çok okuyanlar, zekâ, okuduğunu anlama ve okul başarısı hesaba katıldığında bile daha çok şey biliyordu.',
    limit:
      'Bu bir ilişki, neden-sonuç kanıtı değil. Okuma miktarı da yazar ve dergi adlarını tanımakla ölçüldü; bu bir ölçek, tanınmış yazar okumanın daha çok öğrettiği anlamına gelmez.',
    sources: [
      { label: 'Stanovich ve Cunningham, 1993', ref: '10.1037/0022-0663.85.2.211' },
      { label: 'Moore ve Gordon, 2015', ref: '10.3758/s13428-014-0534-3' },
    ],
  },
  {
    id: 'seri',
    strength: 'sinirli',
    rule: 'Tek boş gün seriyi bozmuyor',
    finding:
      '96 kişinin yeni bir alışkanlık edinişinde bir günü kaçırmak süreci kayda değer biçimde etkilemedi. Serinin bozulduğunu görmek ise devam etme isteğini azaltıyor.',
    limit: 'Alışkanlık ortalama 66 günde oturdu, ama kişiden kişiye 18 ile 254 gün arasında değişti.',
    sources: [
      { label: 'Lally ve ark., 2010', ref: '10.1002/ejsp.674' },
      { label: 'Silverman ve Barasch, 2023', ref: '10.1093/jcr/ucac029' },
    ],
  },
  {
    id: 'gorsel',
    strength: 'sinirli',
    rule: 'Görsel yalnızca konunun kendisini gösteriyorsa ekleniyor',
    finding: 'İlgi çekici ama konuyla ilgisiz görsel ve ayrıntılar, ortalamada öğrenmeyi azaltıyor.',
    limit: 'Etki her çalışmada görülmedi.',
    sources: [
      { label: 'Sundararajan ve Adesope, 2020', ref: '10.1007/s10648-020-09522-4' },
      { label: 'Tislar ve Steelman, 2021', ref: '10.1002/brb3.2322' },
    ],
  },
  {
    id: 'sira',
    strength: 'secim',
    rule: 'Birikme varsa önce emin olup yanıldığın ve yarım kalan kartlar, sonra en çok unuttuğun kart geliyor',
    finding:
      'Uzun bir aradan sonraki dönüşü bu uygulamanın kurallarıyla, 237 kartla bilgisayarda canlandırdık. Az çalışılan günlerde en çok bilgiyi, en çok unutulandan başlamak kurtardı; çok çalışılan günlerde sıralar eşitlendi. Yanıldıklarını öne almak ilk iki haftada en çok 0,7 puan geriden getirdi, iki ay sonunda fark kalmadı. Karşılığında “ertesi gün yoklama” birikme varken de tutuluyor.',
    limit:
      'Benzetim, hafızanın tam da hesabın dediği gibi işlediğini varsayıyor; gerçek kişilerle denenmedi. On binlerce kartlık destelerde başka sıralar daha verimli olabilir.',
    sources: [],
  },
  {
    id: 'oturum',
    strength: 'secim',
    rule: 'Oturum 30, kısa tur 10 kart; birikme bitmeden yeni kart yok; bilemediğin kart 8 kart sonra dönüyor',
    finding:
      '30 kart tek oturumda biter ve uzun bir aradan sonra yılmamanı sağlar. Araya kart girmesi, zor hatırlamanın daha çok işe yaradığı bulgusuna uyuyor; sayıların kendisi araştırmadan gelmiyor.',
    sources: [{ label: 'Pyc ve Rawson, 2009', ref: '10.1016/j.jml.2009.01.004' }],
  },
  {
    id: 'yeni-kart',
    strength: 'secim',
    rule: 'Yeni kartların yüzde 70’i merakına göre, zorluğu da üçte birini bileceğin biçimde seçiliyor',
    finding: 'Kalan yüzde 30 genişlik için: yoksa hep aynı alanda dönerdin. İki oran da deneyden değil, sağduyudan geliyor.',
    sources: [],
  },
  {
    id: 'baglam',
    strength: 'secim',
    rule: 'Her kartta bir ile üç cümlelik bağlam var',
    finding:
      'Kendini sınamanın etkisi metin okuyanlarda (0,71) kelime listesi çalışanlardan (0,56) büyük. Bu, karta bağlam eklemenin işe yaradığını göstermez; bağlam, sorunun ne sorduğu anlaşılsın diye var.',
    limit: 'Hep aynı bağlam koltuk değneğine dönebilir. Bu yüzden bağlam cevabı ele vermez.',
    sources: [
      { label: 'Adesope ve ark., 2017', ref: '10.3102/0034654316689306' },
      { label: 'Smith ve Handy, 2016', ref: '10.1080/09658211.2015.1071852' },
    ],
  },
];
