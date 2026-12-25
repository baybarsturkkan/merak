# Merak

Bilimsel bulgulara dayalı, ücretsiz bir genel kültür uygulaması. Bildiklerin bir gökyüzü olur: her kart bir yıldız, ortadaki karadelik ise unutmak. Tekrar etmediğin yıldız karadeliğe kayar, tekrar edince yörüngesine döner. Telefonda ve bilgisayarda çalışır, cihazlar arasında senkron olur, çevrimdışı da açılır.

**Uygulama:** https://baybarsturkkan.github.io/merak/

## Neler var?

- **Gökyüzü:** kartların alanına ve o anki hatırlama olasılığına göre dizildiği ana sayfa. “Hiç çalışmazsan” çubuğu yıldızların karadeliğe nasıl düşeceğini gösterir. Karadeliğin görüntüsü ışığın bükülmesi hesaplanarak çizilir.
- **Çalışma:** önce tahmin, sonra cevap, “neden?” ve künye: olay ne zaman, nerede oldu, o sırada dünyada başka ne vardı. Her notun altında kartın hangi gün geri geleceği yazar; “Neden bu süreler?” hesabı gösterir.
- **Atlas:** kartların dönen küredeki yeri ve çağlar arasında zaman yolculuğu.
- **Oyunlar:** Yakın plan (ayrıntıdan görseli tanı), Zaman çizgisi (olayları sıraya diz), Nerede? (kürede yerini göster). Oyunlar tekrar zamanlarını değiştirmez.
- **Okuma günlüğü, Rehber ve İstatistik.**

## Neye dayanıyor?

Çıkış noktası “Genel Kültürü Artırmak: Bilimsel Bulgular” belgesiydi; bulgular sonra özgün makalelerle karşılaştırıldı. Aşağıdaki tablo özettir. Her kuralın kaynağı, kanıtının gücü ve sınırı uygulamadaki [Bilimsel dayanak](https://baybarsturkkan.github.io/merak/#/dayanak) sayfasında ([`src/lib/evidence.ts`](src/lib/evidence.ts)).

| Bulgu | Uygulamada |
|---|---|
| Kendini test etmek yeniden okumaktan iyi | Cevabı görmeden önce yazıyor ya da aklından söylüyorsun |
| Bildiğini desteden atmak zararlı | Kart silinmez; FSRS onu giderek seyrekleştirir |
| Tekrarlar aylara yayılmalı | FSRS aralıklı tekrar, hedef %90 hatırlama; en kısa ara 1 gün |
| Aynı gün fazladan tekrarın getirisi sonraki günlerde kayboluyor | Bilemediğin kart oturumda bir kez bilene kadar döner, sonra başka güne kalır |
| Cevabın yanında açıklama görmek, bilgiyi başka yerde kullanmayı kolaylaştırıyor | Her cevaptan sonra “neden?” |
| Önce tahmin etmek, yanlış olsa bile, sorulan bilgiyi daha iyi hatırlatıyor | Yeni kartın cevabını görmeden önce tahmin ediyorsun |
| Aşırı düzeltme (emin olunan hata iyi düzelir ama pekişmezse geri gelir) | Cevaptan önce güven puanı; emin olup yanıldığın kart ertesi gün yeniden sorulur |
| Merak edilen sorunun cevabı daha iyi hatırlanıyor | Merak puanı veriyorsun; yeni kartlar merak ettiğin alanlardan daha çok gelir (soru düzeyindeki bulguyu alanlara genişletmek bizim çıkarımımız) |
| Çok okuyanlar, zekâ hesaba katılsa bile daha çok şey biliyor (ilişki; neden-sonuç kanıtı değil) | Okuma günlüğü, her okumadan 2–3 kart; Rehber’de doğrulanmış kaynaklar |
| Benzer seçenekleri elemek yanlışların nedenini de hatırlatıyor | Karıştırılanlar için “hangisi?” kartları |
| Okurken gelen “biliyorum” hissi yanıltıyor | İstatistikte gerçek hatırlama oranı ve güvenin sonuçla karşılaştırması |

Kart bağlamı, oturumun 30, kısa turun 10 kart olması ve yeni kart oranları ise tasarım seçimi; araştırmadan gelen sayılar değil.

## Nasıl çalışıyor?

```
merak        (herkese açık depo)  uygulama kodu → GitHub Pages
merak-veri   (özel depo)          kartlar/, rehber/ ve kayit/ (tekrar geçmişi, okumalar)
```

- Uygulama verilerini özel `merak-veri` deposundan GitHub API ile okur ve yazar. Başka sunucu yok, ücret yok.
- Her cihaz kendi kayıt dosyasına yazar; çakışma olmaz. İlerleme (FSRS durumu) bu kayıtlardan hesaplanır.
- Kartları Claude Code yazar ve `merak-veri`’ye gönderir; uygulama bir sonraki açılışta çeker.

## Bir cihazı bağlamak (bir kez)

1. GitHub’da [yeni fine-grained token](https://github.com/settings/personal-access-tokens/new?name=Merak&expires_in=366&contents=write) oluştur (bağlantı adı, bir yıllık süreyi ve izni dolu getirir):
   - **Repository access:** Only select repositories → `merak-veri`
   - **Permissions → Contents:** Read and write
2. Uygulamayı aç, token’ı yapıştır, cihaza bir ad ver (ör. bilgisayar).
3. Diğer cihazlar için token kopyalama: bağlı cihazda Ayarlar → “Karekod göster”, telefonda “Karekodu tara”. Sonra bağlı cihazda “Okudu, kodu göster”e bas ve çıkan 10 karakterlik kodu telefona yaz.
4. Telefonda: Safari’de Paylaş → “Ana Ekrana Ekle”; Android Chrome’da ⋮ → “Uygulamayı yükle”. iPhone’da önce ana ekrana ekle, sonra oradan açıp bağla: Safari’nin verisi ayrıdır ve uzun süre açılmazsa silinir.

Token yalnızca bağladığın cihazlarda saklanır ve yalnızca api.github.com’a gönderilir. Karekodun içindeki bilgi, ardından gösterilen kodla şifrelidir; ikisi aynı anda görünmez. Cihaz kaybolursa token’ı GitHub’dan sil; başkasının cihazında işin bitince Ayarlar → “Bu cihazdan çık”.

Token’ın süresi dolunca ana sayfa söyler. O arada verdiğin cevaplar cihazda bekler; Ayarlar’dan yenileyince gönderilir.

## Claude Code ile kart üretmek

Bu klasörde Claude Code’u aç:

| Komut | Ne yapar |
|---|---|
| `/okuma [başlık, bağlantı ya da not]` | Okumayı günlüğe ekler, 2–3 kart çıkarır. Boş bırakırsan uygulamada eklediğin okumaları işler. |
| `/kart-ekle <konu>` | Bir konuda 5–10 kart yazar. |
| `/hangisi [çift]` | Karıştırdığın kavramlar için seçenekli kartlar yazar. |
| `/oneri` | Merakına göre 3 okuma ve kart konusu önerir. |
| `/kart-duzelt` | Uygulamada “Hata bildir” ile işaretlediğin kartları düzeltir. |
| `/rehber [alan]` | Rehber bölümü için kaynak araştırır, doğrular ve ekler; boş bırakırsan merakına göre genişletir. |

## Geliştirme

```
npm install
git clone https://github.com/baybarsturkkan/merak-veri veri
npm run dev        # http://localhost:5173 — yerel veri/ klasörüyle, token gerekmez
npm run deneme     # http://localhost:5174 — verinin kopyasıyla; gerçek ilerlemeye yazmaz
npm test
npm run uctan      # uçtan uca testler: üretim derlemesi + sahte GitHub + gerçek Chrome
npm run kontrol    # kart dosyalarını denetler
npm run ozet       # merak, bekleyen okumalar, hatalı kartlar
```

`main` dalına her push, GitHub Actions ile uygulamayı yeniden yayınlar.

Görseller Wikimedia Commons’tan (yazar ve lisans her görselin altında), kıyı çizgileri Natural Earth’ten gelir.
