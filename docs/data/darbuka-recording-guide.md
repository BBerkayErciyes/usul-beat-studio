# Darbuka kayıt rehberi

Bu rehber kayıt yapacak darbukacı içindir. Teknik bilgi gerekmez. Kayıtlar iki işe yarar: bilgisayara gerçek
bir darbukacının zamanlamasını öğretmek ve tek vuruşlardan bir ses seti yapmak.

**İzin metni imzalanmadan kayda başlamayın.** Son bölüme bakın.

## 1. Ne çalacaksınız?

**Ritim kayıtları:** 2 ritim x 4 tempo x 3 stil = 24 kayıt, her biri 2 dakika. Toplam 48 dakika çalım. Molalarla
yarım gün ayırın.

| Ritim | Tempolar (dörtlük nota / dakika) | Aynı tempo, sekizlik sayarsanız |
| --- | --- | --- |
| 9/8 roman (2+2+2+3) | 80, 100, 120, 140 | 160, 200, 240, 280 |
| 4/4 maksum (düyek) | 75, 95, 120, 150 | 150, 190, 240, 300 |

| Stil | Nasıl? |
| --- | --- |
| `sade` | Yalnızca ana vuruşlar, süsleme yok |
| `normal` | Bir şarkıya eşlik eder gibi |
| `suslu` | Bol süsleme, 4 ve 8 ölçüde bir geçiş |

- Ritmi **kendi bildiğiniz gibi** çalın. Kalıbı biz tarif etmiyoruz. 9/8'in hangi vuruşlarında düm, hangilerinde
  tek çaldığınızı not edin.
- Bir tempo size doğal gelmiyorsa zorlamayın. Çalabildiğiniz en yakın tempoyu seçip not edin.
- Küçük hatalar sorun değil, durmayın. Ritim tamamen koparsa kaydı baştan alın.

**Tek vuruşlar:** düm, tek ve ka. Ayrıca kullandığınız diğer vuruşlar (şaplak gibi), her biri ayrı dosyaya.

- 5 güç: çok hafif, hafif, orta, sert, çok sert. Her güçte 8 vuruş.
- Her vuruştan sonra ses tamamen bitene kadar bekleyin (yaklaşık 2 saniye). Bu bölümde klik yok.

## 2. Klik

- Klik **yalnızca kulaklıkta** olsun. Mikrofona klik sesi karışan kayıt kullanılamaz. Kapalı kulaklık veya
  kulak içi kulaklık kullanın, sesi gerektiği kadar açın.
- Klik dosyalarını proje sahibi gönderir. Her kayıtta o ritim ve tempoya ait dosyayı kullanın:

| Ritim | Klik dosyaları |
| --- | --- |
| 9/8 roman | `klik_roman98_80.wav`, `klik_roman98_100.wav`, `klik_roman98_120.wav`, `klik_roman98_140.wav` |
| 4/4 maksum | `klik_maksum44_75.wav`, `klik_maksum44_95.wav`, `klik_maksum44_120.wav`, `klik_maksum44_150.wav` |

- Dosyada önce 2 ölçü sayma, sonra 2 dakika klik var. 9/8'de her sekizlikte, 4/4'te her dörtlükte bir klik
  duyulur. Ölçünün ilk vuruşu en tiz ve en güçlü, grupların başı orta, diğerleri hafiftir.
- Önce kaydı, sonra klik dosyasını başlatın. **Saymadaki 2 ölçüyü kaydedin:** kulaklığı mikrofona yaklaştırın.
  Sonra kaydı durdurmadan kulaklığı takın ve hazır olunca bir ölçü başında girin. Hemen girmeniz gerekmez.
  Zamanlamayı bu kliklere göre ölçeriz.
- Klik bitene kadar çalın. Klik dosyasını değiştirmeyin, MP3'e çevirmeyin.
- Kliği çalan cihaz ile kaydeden cihaz farklı olabilir. Bluetooth kulaklık kullanmayın, sesi geciktirir.

## 3. Oda ve mikrofon

- Halı, perde ve koltuk olan küçük, sessiz bir oda seçin. Banyo, mutfak ve boş oda yankı yapar.
- Pencereyi kapatın. Klima, buzdolabı ve bildirimleri susturun.
- Mikrofonu derinin 30-50 cm önüne, hafif yandan koyun. Bütün kayıtlarda yeri ve darbukanın akordu aynı
  kalsın. Yerin fotoğrafını çekin.
- En sert vuruşlarınızla deneme yapın. Ses göstergesi kırmızıya girmesin, en yüksek nokta -12 ile -6 dB
  arasında olsun.

| Mikrofonla | Telefonla |
| --- | --- |
| WAV, 44100 Hz, 24 bit, mono | WAV kaydeden bir uygulama. Sesli mesaj veya MP3 olmaz |
| Efekt, kompresör ve gürültü temizleme kapalı | Uçak modu açık. Otomatik ses ayarı ve gürültü engelleme kapalı |
| Kazancı bir kez ayarlayın, sonra değiştirmeyin | Telefonu yumuşak bir zemine sabitleyin, elde tutmayın |

Kesme, düzeltme veya ses yükseltme yapmayın. Ham dosyayı gönderin.

## 4. Dosya adları

Küçük harf kullanın. Türkçe karakter ve boşluk kullanmayın. Sondaki sayı deneme numarasıdır.

| Tür | Biçim | Örnek |
| --- | --- | --- |
| Ritim | `oyuncu_ritim_tempo_stil_deneme.wav` | `ayse_roman98_120_normal_1.wav`, `ayse_maksum44_95_sade_1.wav` |
| Tek vuruş | `oyuncu_vurus_guc_deneme.wav` | `ayse_dum_3_1.wav` (güç 1 ile 5 arası) |

Tempo her zaman dörtlük nota sayısıdır. Yanına bir `notlar.txt` ekleyin: tarih, darbukanın markası ve boyu,
mikrofon veya telefon, sorun olan kayıtlar. Dosyaları kişisel bağlantıyla gönderin, herkese açık bir yere
yüklemeyin.

## 5. Yazılı izin

Her oyuncuyla kayıttan önce yazılı ve imzalı bir izin yapılır. Metin en az şunları açıkça yazar:

- **Taraflar ve kayıtlar:** kim, hangi tarihte, hangi dosyalar.
- **Yapay zekâ eğitimi:** kayıtlar model eğitmek için kullanılır. Eğitilmiş bir modelden tek bir kayıt geri
  çıkarılamaz. İzin geri alınırsa ne olacağı da yazılır.
- **Ticari kullanım:** model, ses seti ve bunlarla üretilen müzik satılabilir.
- **Ses örneği kullanımı:** tek vuruşlar kesilir, düzenlenir ve kullanıcıların ürettiği ritimlerde duyulur.
- **Ödeme:** tutar, tarih, tek seferlik mi yoksa gelirden pay mı.
- **İsim:** oyuncunun adı yazılacak mı, nerede ve nasıl. İstemezse adı hiçbir yerde geçmez.
- **Süre ve ülke:** iznin ne kadar süre ve nerede geçerli olduğu, başkasına devredilip devredilemeyeceği.
- **Oyuncunun beyanı:** çalan kendisidir, kayıtta başkasına ait müzik yoktur.
- **Kişisel veriler:** ad, iletişim ve ödeme bilgisi nerede ve ne kadar süre saklanır.

**Bu liste hukuki metin değildir. İzin metnini, ticari kullanımdan önce mutlaka bir avukat hazırlamalı veya
kontrol etmelidir.** İmzalı izin gelmeden hiçbir kayıt `data/` klasörüne veya `data/manifest.yaml` dosyasına
girmez.
