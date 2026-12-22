# Merak

Bilimsel bulgulara dayalı genel kültür uygulaması. Dayanak: “Genel Kültürü Artırmak: Bilimsel Bulgular” belgesi (hatırlama pratiği, aralıklı tekrar/FSRS, ön test, aşırı düzeltme, merak, karma çalışma, okuma günlüğü).

## Yapı

- **Uygulama** (bu depo, herkese açık): Vite + React + TypeScript, `ts-fsrs`, `zod`. GitHub Pages’e `.github/workflows/deploy.yml` ile yayınlanır: https://baybarsturkkan.github.io/merak/
- **Veri** (`veri/`, ayrı ve özel depo `baybarsturkkan/merak-veri`, bu depoda gitignore’da):
  - `veri/kartlar/<alan>.json` — kart içeriği. **Yalnızca Claude Code yazar.**
  - `veri/rehber/<alan>.json` — Rehber sekmesindeki kaynak rehberleri (alanlar + `genel`). Claude Code `/rehber` ile araştırıp yazar; şema `GuideSchema`, kaynak kimliği `<alan>-k01` asla değişmez.
  - `veri/kayit/<YYYY-MM>-<cihaz>.jsonl` — olay günlüğü. Her cihaz yalnızca kendi dosyasına ekler; Claude Code `-claude` dosyasına `npm run olay` ile yazar. Var olan satırlar asla değiştirilmez.
- FSRS durumu dosyada tutulmaz; olaylardan her yüklemede yeniden hesaplanır (`src/lib/state.ts` → `derive`).
- Tarayıcı veriye GitHub API ile erişir (`src/store/github.ts`, fine-grained token). `npm run dev` iken `veri/` klasörü bir Vite ara katmanıyla sunulur (`tools/veri-plugin.ts`), token gerekmez.

Tasarım fikri: **bildiklerin bir gökyüzü.** Her kart bir yıldız; açısı alanı, merkeze uzaklığı çağı, parlaklığı o anki hatırlama olasılığıdır. Dil, İznik çinisi ile gök haritasının birleşimidir (kobalt, turkuaz, mercan; Alegreya + Hanken Grotesk).

Önemli dosyalar:
- `src/lib/schema.ts` (kart, olay, rehber şeması), `src/lib/state.ts` (olaylardan durum), `src/lib/srs.ts` (FSRS, `isDue`, `recallNow`, oturum kuyruğu, merak ve zorluğa göre yeni kart seçimi), `src/lib/stats.ts`, `src/lib/match.ts` (cevap karşılaştırma).
- `src/lib/atlas.ts` (çağ ölçeği, gökyüzü yerleşimi, çağdaşlar), `src/lib/games.ts` (oyun kuralları), `src/lib/pair.ts` (karekodla cihaz bağlama), `src/lib/reminder.ts` (takvim hatırlatıcısı).
- `src/store/sync.ts` (önbellek + gönderim kuyruğu).
- `src/pages/Bugun.tsx` + `src/components/Sky.tsx` (ana sayfa, gökyüzü), `src/pages/Atlas.tsx` + `src/components/Globe.tsx` (küre, zaman yolculuğu), `src/pages/Oyun.tsx`, `src/pages/Calisma.tsx` (çalışma akışı), `src/pages/Rehber.tsx`, `src/components/Kunye.tsx` (kartın yılı, yeri, çağdaşları).

## Komutlar

```
npm run dev       # yerel geliştirme (veri/ klasörüyle; gerçek kayda yazar)
npm run deneme    # aynı uygulama, verinin .deneme/ içindeki kopyasıyla (port 5174) — arayüz denerken BUNU kullan
npm run dev:ag    # yerel ağa açar (telefondan bakmak için)
npm test          # birim testleri
npm run build     # tip kontrolü + üretim derlemesi
npm run kontrol   # veri/kartlar ve veri/rehber şema ve yineleme denetimi — kart ya da rehber yazdıktan sonra ŞART
npm run ozet      # merak, alanlar, bekleyen okumalar, hatalı kartlar, sıradaki kimlikler
npm run ozet -- --sorular <alan|hepsi>   # var olan sorular (yinelemeyi önlemek için)
npm run olay -- '<json>'                 # olay günlüğüne kayıt (okuma, isaret-cozuldu…)
npm run gorsel -- --ara "<arama>"        # Wikimedia Commons'ta görsel ara
npm run gorsel -- "File:<ad>"            # karta eklenecek hazır image nesnesi (lisans ve yazar Commons'tan)
npm run gorsel -- --eksik [alan]         # görselsiz kartlar
npm run gorsel -- --denetle              # tüm kart görselleri açılıyor mu
```

Claude Code komutları (`.claude/skills/`): `/kart-ekle`, `/okuma`, `/hangisi`, `/oneri`, `/kart-duzelt`, `/rehber`, `/gorsel`.

## Kart şeması

```json
{
  "id": "tarih-0019",
  "type": "soru",
  "domain": "tarih",
  "tags": ["osmanli", "reform"],
  "context": "1–3 cümlelik bağlam; cevabı ele vermez.",
  "question": "Tek bir şeyi soran soru?",
  "answer": "Kısa cevap",
  "accept": ["kabul edilen", "başka yazımlar"],
  "why": "Neden doğru ya da neden önemli; bildiklerine bağlayan 1–3 cümle.",
  "source": { "readingId": "okuma-…", "ref": "Yazar, Eser" },
  "image": {
    "src": "https://thumb.wikimedia.org/wikipedia/commons/thumb/…/960px-….jpg",
    "page": "https://commons.wikimedia.org/wiki/File:….jpg",
    "alt": "Görselin ne gösterdiği, tek cümle.",
    "credit": "Yazar · Kamu malı",
    "show": "cevap",
    "w": 960,
    "h": 640
  },
  "label": "Tanzimat Fermanı",
  "when": { "from": 1839 },
  "where": { "name": "İstanbul", "lat": 41.01, "lon": 28.97 },
  "level": 2,
  "createdAt": "2026-10-26T12:00:00.000Z",
  "createdBy": "claude"
}
```

- `type: "hangisi"` kartlarında `options` (2–4 seçenek) zorunlu ve `answer` bunlardan biri olmalı; `accept` kullanılmaz.
- `image` isteğe bağlıdır; `src`, `page`, `credit`, `w`, `h` alanlarını elle yazma, `npm run gorsel -- "File:…"` çıktısından al. `show`: `cevap` (varsayılan, cevaptan sonra) ya da `soru` (tanıma kartı: görsel soruyla gelir, atıf cevaptan sonra açılır).
- **Künye** (gökyüzü, Atlas ve oyunlar bunlarla çalışır; `accept` gibi isteğe bağlıdır ama her yeni karta yazılır):
  - `label`: konunun 2–48 karakterlik adı (“Sputnik 1’in fırlatılışı”). Öğrenilmemiş kartta gösterilmez, cevabı içerebilir.
  - `when`: `{ from, to?, approx? }`; MÖ yıllar eksi (MÖ 399 → `-399`). Olayın, eserin ya da kişinin en bilinen yılı. Zamansız kavramlara yazma.
  - `where`: `{ name, lat, lon }`; konunun geçtiği gerçek yer. Yer bilgisi zorlama olacaksa yazma.
  - `level`: 1 herkesin duyduğu, 2 meraklının bildiği, 3 şaşırtıcı ya da uzman işi. Uygulama, bilme oranına göre zorluğu kendisi ayarlar.
- `id` = `<alan>-<4 hane>`; sıradaki kimliği `npm run ozet` ya da `npm run kontrol` gösterir. Kimlik **asla değişmez ve yeniden kullanılmaz** (tekrar geçmişi kimliğe bağlıdır).
- Alanlar: `tarih, siyaset-toplum, bilim, teknoloji, sanat, edebiyat, muzik-sinema, cografya, felsefe, ekonomi`.
- Dosya, 2 boşluk girintili bir JSON dizisidir; yeni kartlar dizinin sonuna eklenir.

## Kart yazım kuralları (belgedeki bulgulardan)

1. **Hatırlanabilir tek bilgi.** Soru tek bir şeyi sorar; cevap birkaç kelimedir (60 karakteri aşmasın). Liste sorma (“7 harikayı say”). Yaygın yazım farkları ve eş anlamlar için `accept` ekle.
2. **Bağlam şart** (metin pasajlarında test etkisi daha büyük): `context` 1–3 cümle; durumu kurar ama cevabı söylemez. Tek kelimelik, bağlamsız ezber kartı yazma.
3. **“Neden?” şart** (ayrıntılandırıcı sorgulama, kendine açıklama): `why` bilginin neden doğru ya da önemli olduğunu ve başka bir bilgiye bağlantısını anlatır. Cevabı yalnızca tekrarlamaz.
4. **Merak uyandır.** Şaşırtıcı, bağlantı kuran, “bunu bilmiyordum” dedirten bilgileri seç. `npm run ozet`’teki merak tablosunda yüksek alanlara öncelik ver, ama genişlik için diğer alanları da ihmal etme.
5. **Karıştırılanlar için “hangisi?”** (karma çalışma benzer kategorilerde işe yarar): benzer sanat akımları, yakın dönemler, benzer kavramlar. Mümkünse 3–4 seçenek yaz; iki seçenekte şansa tutturmak kolaydır. Doğru seçeneğin yeri karttan karta değişsin.
   - **“Neden?” soruları da yaz**: her 6–8 karttan biri nedeni sorsun; cevap yine 60 karakteri aşmasın ve `accept`’te birkaç doğal söyleyiş bulunsun.
6. **Doğruluk.** Yalnızca iyi bilinen, doğrulanabilir bilgiler. Emin değilsen WebSearch ile doğrula ya da yazma. Sayılarda “yaklaşık” kullan. Tartışmalı konularda tartışmalı olduğunu söyle ya da kartı yazma.
7. **Okumadan kart:** her okumadan 2–3 kart; `source.readingId` okuma kimliğini, `source.ref` “Yazar, Eser”i taşır.
8. Türkçe, doğal ve sade dil; tipografik tırnak “ ” kullan (JSON içinde " kaçırmak zorunda kalma).
9. Kullanıcının bildiği kartlar silinmez. Hatalı kart, kimliği korunarak yerinde düzeltilir.
10. **Görsel, bilgi katıyorsa** (ikili kodlama): eser, yapı, portre, yer, belge, nesne ya da bilimsel görüntü. Soyut kavramlara süs görseli koyma.
    - Yalnızca Wikimedia Commons ve `npm run gorsel` ile; lisansı ve yazarı elle yazma. Telifi süren eserler (ör. Guernica, Dalí) Commons’ta yoksa görsel ekleme.
    - Net, büyük, konunun kendisini gösteren görsel seç (pul, kopya ya da küçük ayrıntı değil).
    - Tanıma kartı (`show: "soru"`): soru görsele değinir (“Bu tablonun ressamı kimdir?”); `alt` ve `context` cevabı söylemez. Görsel yüklenemezse `alt` gösterilir, o yüzden `alt` tek başına da ipucu olsun.
    - Var olan karta görsel eklemek serbesttir (kimlik, soru, cevap aynı kalır).

## Her kart yazımından sonra

1. `npm run kontrol` — hata kalmayana kadar düzelt. Görsel eklendiyse `npm run gorsel -- --denetle`.
2. Yeni kartları kullanıcıya kısaca göster (soru → cevap).
3. Veri deposunu gönder:
   ```
   git -C veri add -A
   git -C veri commit -m "kart: <kısa açıklama>"
   git -C veri push
   ```
   Uygulama bir sonraki açılışta ya da yenilemede yeni kartları çeker.

## Kod değişikliklerinde

- `npm test` ve `npm run build` geçmeli. Uygulama deposuna push GitHub Pages’i yeniden yayınlar.
- Var olan olay türlerinin biçimini değiştirme; eski olaylar okunabilir kalmalı. Yalnızca isteğe bağlı alan ya da yeni olay türü eklenebilir (eski sürüm tanımadığı türü atlar ve “okunamadı” diye sayar).
- `oyun` olayları tekrar zamanlarını etkilemez; `tekrar-iptal` bir notu geri alır, eski satırı silmez.
- Tekrarın zamanı gelip gelmediğini `isDue` ile sor; `fsrs.due <= now` yazma (tekrarlar gün bazlıdır).
