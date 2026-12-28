Darbuka kitleri ve trap miksi, ikinci karşılaştırma
===================================================

Bütün dosyaların ses yüksekliği eşit: {lufs:.1f} LUFS (ITU-R BS.1770). Aynı beat içinde vuruşlar, zamanlama ve
şiddetler de aynı.

D1  Kuru darbuka      gerçek kayıt, FreePats World Percussion, CC0
D2  Derin darbuka     gerçek kayıt, VCSL, CC0. Varsayılan kit
K3  Elektronik        sentez. Trap ile ön ayar almaz

a_9-8_...    Aynı 9/8 beat, üç kitle. 9/8'de ön ayar hiç kullanılmaz.
b_beat1_...  Aynı 4/4 trap beat, D2 ile: ön ayarsız, V1, V2, V3.
b_beat2_...  Aynı dörtlü, başka bir beat ile.
c_beat1_...  b_beat1 ile aynı beat, D1 (ön ayarsız ve V3) ve K3 ile.

V1  Tek ve ka koyulaşır (1100 Hz üstü -8 dB) ve kısılır. Akort değişmez.
V2  Bütün darbuka 3 yarım ses pes.
V3  Bütün darbuka 2 yarım ses pes, tek ve ka biraz koyulaşır (-6 dB) ve kısılır. Varsayılan.
Üçünde de kick 1,4 dB kısık ve daha kısa, hi-hat 1,9 dB kısık.

Ölçümler. Dum, tek ve kick için ana vuruşların ortalaması, dB. "Kick sonrası": vuruştan 60 ile 250 ms sonra,
90-400 Hz arasında dum'un kick'ten ne kadar yüksek olduğu. Döngü: döngü noktasındaki sıçrama, beat içindeki en
büyük sıçramaya oranı. Tıklama olsaydı 1'e yakın olurdu.

dosya                    LUFS  dum-tek dum-kick kick sonrası onset ms   döngü
{table}

LUFS sütunu, dosyalar eşitlenmeden önceki değerdir.

İki kayıtlı kitte de gerçek ka yok: ka yerine daha kısık ve koyu bir tek kullanılıyor.
Sayılar hangisinin iyi olduğunu söylemez. Kulakla kontrol eden olmadı.
Ön ayarı değiştirmek: sound/catalog.yaml dosyasında default_preset satırı.
