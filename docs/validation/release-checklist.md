# Yayın öncesi kontrol listesi

İnsan gerektiren bütün açık testler. En kısa süreni ve en çok şeyi etkileyeni önce geliyor. Kulaklık tak, ses düzeyini bir kez
ayarla ve test boyunca değiştirme. Cevapları bu dosyaya yaz.

Adresler: tam sistem http://127.0.0.1:15173, statik demo http://127.0.0.1:15175. Kapalıysa:

```powershell
docker compose --profile app up -d --build --wait        # tam sistem, depo klasöründe
cd web; npm ci; npm run build:demo; npm run serve:demo   # statik demo
```

| Bölüm | Süre | Yayın için gerekli |
| --- | --- | --- |
| A Dosyaları dinle: ön ayar, kit, döngü, öğrenilmiş davul | 25 dk | Evet |
| B Stüdyoda dinle ve çal | 25 dk | Evet |
| C Firefox ve telefon | 10 dk | Evet |
| D Yayın kararları | 10 dk | Evet |
| E Başkaları gerekir: müzisyen, 5 kullanıcı | günler | Hayır, ama ticari kullanımdan önce şart |
| F Eski testler: Suno, ilk dinleme seti | 60 dk | Hayır |

Süreler tahmindir.

## A. Dosyaları dinle (25 dk)

Klasör: `output/kit-comparison-2`. Ses yükseklikleri eşit, vuruşlar aynı. Dosyaları döngüde çal.

**A1. Ön ayar, 5 dk.** `b_beat1_D2_0-without.wav`, `b_beat1_D2_V1.wav`, `..._V2.wav`, `..._V3.wav`, sonra aynısı `b_beat2_...`
ile. Soru: dum ile kick ayrı ayrı duyuluyor mu, tek fazla öne çıkıyor mu, darbuka hâlâ darbuka gibi mi?

- En iyisi (yok / V1 / V2 / V3): ______ Neden: ______
- Şu anki varsayılan V3 (`trap-v3-1`). Başka bir şey seçersen: `sound/catalog.yaml` dosyasında `default_preset`, sonra backend
  ve worker'ı yeniden derle, demoyu yeniden oluştur.

**A2. Kit, 5 dk.** 9/8: `a_9-8_D1.wav`, `a_9-8_D2.wav`, `a_9-8_K3.wav`. 4/4: `b_beat1_D2_V3.wav`, `c_beat1_D1_V3.wav`,
`c_beat1_K3.wav`.

- Varsayılan kit hangisi olsun (D1 kuru / D2 derin / K3 elektronik)? Şu an D2: ______
- Yayında kalmaması gereken bir kit var mı? ______
- Kayıtlı kitlerde gerçek ka yok, yerine koyu ve kısık bir tek var. Rahatsız ediyor mu? ______

**A3. Döngü noktası, 5 dk.** `a_9-8_D1.wav` ve `b_beat1_D2_V3.wav` dosyalarını en az dörder tur döngüde çal. Her tur 17-25 sn.
Oynatıcın araya boşluk koyuyorsa B2'de stüdyoda dinle. Ölçümde tıklama yok (bkz. `worker/tests/test_loop_point.py`), kulakla
bakılmadı.

- Tıklama, kesilen ses veya tempo sıçraması var mı (evet / hayır, hangi dosya)? ______

**A4. Öğrenilmiş davul, kör karşılaştırma, 10 dk.** Klasör: `output/learned-drums`. Dosyalar yoksa: `ml` klasöründe
`uv run usul-ml-listening-set`. Üç set var (`1-`, `2-`, `3-`). Bir setin üç dosyasında darbuka aynı, davul farklı: biri
kurallı trap, biri basit istatistik, biri eğitilmiş model. Hangisinin hangisi olduğu `answer-key.txt` içinde: **bütün
cevapları yazmadan açma.** Ses yükseklikleri eşit.

| Set | En iyisi (a / b / c) | En kötüsü | Darbukayı en az ezen | En "insan çalmış" gibi olan |
| --- | --- | --- | --- | --- |
| 1 | | | | |
| 2 | | | | |
| 3 | | | | |

- Bu dosyalardan birinde kulağı rahatsız eden bir şey (yanlış vuruş, kayan zamanlama, fazla dolu)? ______
- Cevaplardan sonra anahtarı aç. "Öğrenilmiş (deneysel)" seçeneği kalsın mı (kalsın / kaldır)? ______
  Trap varsayılan olarak kalıyor; modeli varsayılan yapmak ayrı bir karar.

## B. Stüdyoda dinle ve çal (25 dk)

Chrome ile, statik demo adresinde. Aynı kod olduğu için tam sistemde tekrar gerekmez, B6 hariç.

**B1. 9/8 ve 4/4 hissi, 8 dk.** Her ritimde 3 beat üret: varsayılan ayarlar, sonra yoğunluk ve çeşitlilik 1, sonra groove 0 ve 1.

- 9/8: 2+2+2+3 diye sayabiliyor musun, son grup uzun mu (evet / hayır)? ______
- 9/8 doğallığı 0-2: ______ 4/4 doğallığı 0-2: ______
- Kötü çıkan beatlerin seed ve ayarları: ______
- Groove 1 fazla mı? ______ Varsayılan ayarlar değişsin mi (`web/src/settings/defaults.ts`)? ______

**B2. Döngü ve oynatma çizgisi, 4 dk.** Bir 9/8 beati çal, 3 tur dinle. Çizgi vuruşun üstünden geçerken ses gelmeli. Bir de
Bluetooth kulaklıkla dene.

- Döngü başına dönerken duyulan bir şey var mı? ______
- Çizgi ile ses, kablolu (aynı / çizgi önde / ses önde): ______ Bluetooth: ______

**B3. Düzenleme, 3 dk.** `Edit` ile aç. Çalarken vuruş ekle, sil, şiddetini değiştir, geri al. Darbuka akordunu oynat, kiti
değiştir.

- Değişiklik beklediğin anda duyuluyor mu? ______ Kit değişince ses yüksekliği atlıyor mu? ______

**B4. Klavyeyle kayıt ve gecikme, 7 dk.** Tuşlar F, J, K, kayıt R. Önce `Measure` ile gecikmeyi ölç, `Use ... ms` ile kaydet.
Sonra metronomla birlikte 2 tur kaydet. `Snap recorded hits to the grid` açıkken ve kapalıyken dene.

- Ölçülen gecikme, kablolu: ______ ms Bluetooth: ______ ms
- Tuşa basınca ses geç geliyor mu? ______
- Kaydedilen vuruşlar çaldığın yere mi düşüyor (açık / kapalı)? ______

**B5. Metinler, 2 dk.** Sayfayı Türkçeye al. Garip veya yanlış cümle: ______

**B6. Tam sistem, 1 dk.** http://127.0.0.1:15173 adresinde bir beat üret, düzenle, kaydet, iki dosyayı indir. WAV ve MIDI
dosyasını kullandığın DAW'da aç.

- Tempo ve ölçü doğru mu, kanal 10'da darbuka sesleri geliyor mu? ______

## C. Firefox ve telefon (10 dk)

Otomatik testler demoyu Chromium, Firefox ve Linux'taki WebKit'te deniyor, ikisi telefon boyunda dokunmayla: hazır olma,
beat üretme, çalma (çizgi ilerliyor, ses motoru sinyal üretiyor), düzenleme, kaydetme, yenileme, iki dosyayı indirme. Bunları
elle tekrarlama. Kalanlar testin yapamadıkları: duymak, gerçek cihaz, parmak. **Linux WebKit'i iPhone'daki Safari değildir.**

**C1. Firefox, 3 dk.** http://127.0.0.1:15175 adresinde bir 9/8 beat üret, çal, `Edit` içinde `Measure` ile ölçmeden 2 tur
klavyeyle kaydet.

- Ses geliyor mu, takılıyor mu? ______ Çizgi ile ses aynı mı? ______
- Kaydedilen vuruşlar bastığın yere mi düşüyor? (Geç düşme hatası düzeltildi, kulakla bakılmadı.) ______

**C2. Android telefon, 7 dk.** Demo yalnızca `localhost` veya HTTPS adresinde çalışır, bu yüzden telefonun Wi-Fi adresi olmaz:

1. Telefonda USB hata ayıklamayı aç, kabloyla bağla.
2. Bilgisayarda Chrome'da `chrome://inspect/#devices` aç, `Port forwarding` içinde `15175` için `localhost:15175` ekle ve etkinleştir.
3. Telefonda Chrome ile `http://localhost:15175` aç. Bir beat üret, çal, bir vuruş ekle, kaydet, WAV indir. Ekranı kapatıp
   aç, tekrar çal.

- Model ve Chrome sürümü: ______ Kaç saniyede hazır oldu? ______
- Ses duyuluyor mu, takılıyor mu? Ekran kapanıp açılınca çalıyor mu? ______
- Parmakla istediğin hücreye basabiliyor musun (hücreler yaklaşık 24 px)? Izgarayı yana kaydırmak kolay mı? ______
- İndirilen WAV telefonda açılıyor mu? ______

**C3. iPhone, yayından sonra, bağlantıyı paylaşmadan önce.** Yerel test mümkün değil. Safari'de:

- Sessiz mod kapalıyken ilk dokunuşta ses geliyor mu? Sessiz moddayken ne oluyor? ______
- Üret, çal, düzenle, kaydet, sayfayı yenile, WAV indir ve Dosyalar'da aç. Hangi adımda sorun çıktı? ______
- Üç dört beat açtıktan sonra sayfa kendiliğinden yeniden yükleniyor mu (bellek)? ______

## D. Yayın kararları (10 dk)

- [ ] Commit'lerde kişisel e-posta adresin var. Depo herkese açılınca görünür. Kabul mü, yoksa önce geçmiş mi değişsin? ______
- [ ] `LICENSE` "bütün hakları saklıdır" diyor: kod okunabilir, kullanılamaz. Böyle mi kalsın? ______
- [ ] `docs/` içinde iç notlar da var (Suno testi, fiyat ve müşteri hedefleri, "Berkay" adı geçen dinleme notları). Açık kalsın mı? ______
- [ ] 9/8 kör karşılaştırmasının sırası koddan bulunabilir. Oyuncular cevap vermeden depo açılırsa depo adresini onlara verme.
- [ ] README'yi iki dakikada oku. Yanlış veya abartılı cümle: ______
- [ ] Yayın adımları: [docs/deployment.md](../deployment.md). Canlı adresi README'deki TODO satırına yaz.

## E. Başka insanlar gerekir

**E1. Müzisyen onayı, 9/8 ve 4/4.** `cd worker; uv run usul-beat player-files` dosyaları yazar. Oyuncuya yalnızca
`output/player-files/1-karsilastirma` ve `2-klik` klasörlerini gönder. Üst klasördeki cevap anahtarını açma ve gönderme.
Sorular: `docs/data/darbuka-answer-sheet.txt`.

- 9/8 kalıbı: ______ 4/4 kalıbı: ______ Tarih ve kim: ______
- Onaydan sonra `verified_by_musician` alanını yalnızca sen değiştir.

**E2. 5 kullanıcı, kişi başı 10 dk.** Demoyu aç, yardım etmeden şunu iste: "Bir beat yap, bir vuruşu değiştir, kaydet, WAV
olarak indir."

| Kişi | Üretti | Düzenledi | İndirdi | Nerede takıldı |
| --- | --- | --- | --- | --- |
| 1 | | | | |
| 2 | | | | |
| 3 | | | | |
| 4 | | | | |
| 5 | | | | |

## F. Eski testler

- **F1. İlk dinleme seti, 20 dk.** `output/listening-set-rule-v1`, cevaplar aynı klasördeki `scores.md` içine. Dosyalar eski sentez
  kitle yapıldı, yalnızca kalıbı ve zamanlamayı değerlendir.
- **F2. Suno karşılaştırması, 40 dk.** [suno-listening-test.md](suno-listening-test.md)

## G. Rap stüdyosu, ses testi (25 dk)

Yayın listesinden ayrı: rap stüdyosunun sonraki fazları buna bağlı. `cd worker; uv run usul-beat sound-test`, sonra
`uv run python tools/build_listening_page.py ../output/sound-test-2`. `output/sound-test-2/index.html` çift tıklayınca
açılır (depoda değil). Cevapları oradaki düğmeyle kopyala.

- 1. tur (2026-12-28): dark olur, hard olmaz. Ayrıntı: docs/design/rap-beat-maker.md.
- 2. tur (2026-12-29): dark ana döngü iyi, hiçbir yerde gürültü yok. Hard'da üç yön de çok iyi, seçilen A.
- Faz 2, dark ritim üreticisi: 8 seed dinlendi (komut artık yok). Sonuç (2026-12-29): ritim onaylandı (7 seed "çok iyi", 1 "iyi"), ama 8 seed birbirine çok benziyor.
- Tam şarkılar ve çeşitlilik: `cd worker; uv run usul-beat song-test`, sonra
  `uv run python tools/build_song_page.py ../output/song-test`. `output/song-test/index.html`. Sonuç (2026-12-29): 6 şarkı 5/5, 12 döngünün 11'i 5/5, hepsi rap için kullanılır.
- Cila turu: `output/polish-test/index.html`. Sonuç: ______
- Yeni stiller ve çeşitlilik (9 dk): `output/variety-test/index.html`, yapan: `uv run python tools/build_variety_page.py ../output/variety-test`. Sonuç: (2026-12-29) hepsi 4 ya da 5, seed'ler açıkça farklı, ama ritim her yerde aynı. Boom bap'teki çıtırtı istenmiyor.
- Aynı melodi, başka ritim (7 dk): `output/rhythm-test/index.html`, yapan: `uv run python tools/build_rhythm_page.py ../output/rhythm-test`. Sonuç: ______
- Bitmiş miks, önce ve sonra (6 dk): `output/mix-test/index.html`, yapan: `uv run python tools/build_mix_page.py ../output/mix-test`. Sonuç: ______

## H. Rap stüdyosu (15 dk, render bekleme dahil)

http://127.0.0.1:15173. A, B ve C bölümleri eski usul stüdyosunu anlatır (etiket `usul-studio-v1`).

1. Stil seç, "2 dk" ile bir şarkı yap. "Tam şarkı" ve "Loop" arasında geç, bölümlere tıkla. Sonuç: ______
2. Aynı seed ile "4 dk". Tekrar eden bölümler sıkıyor mu? Sonuç: ______
3. "Atmospheric Dark Trap, rich" ile bir şarkı. Sade Dark'tan iyi mi? Sonuç: ______
4. Stem ZIP'i bir DAW'a at: parçalar birlikte doğru çalıyor mu? Sonuç: ______
5. Vokal: kulaklıkla bir bölüm kaydet, "Çal" ile dinle. Vokal beat'e oturuyor mu, "Başlangıç" kaç saniye kaydırılınca oturdu?
   Miksi indir ve aynı mı diye dinle. Sonuç: ______
