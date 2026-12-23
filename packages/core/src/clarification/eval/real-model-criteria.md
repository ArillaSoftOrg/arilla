# Karar 0283 — gerçek model kalibrasyon koşusu: kabul kriterleri

Bu dosya, koşu sonuçları görülmeden ÖNCE yazıldı ve commit'lendi (commit zamanı kanıttır).
Değerlendirme AI tarafından yapılır (insan etiketi yok); bu yüzden sonuçlar "AI değerlendirmesi" diye
raporlanır. Model tek örneklemlidir (sıcaklık rastgeleliği): tek koşu bir ölçüm, kesinlik değildir.

## Düzen
- Gerçek model: üretimdeki yorumlayıcı (`GeminiChatInterpreter`, `CHAT_CLARIFY_V2=on`,
  `CHAT_MODEL_QUESTION=on`), tek deneme, kısa zaman aşımı. Karar: gerçek `decideNextStep`.
- Katalog profili: bir kısım senaryoda yok (`null`), telefon senaryolarında bilerek kirli
  (p25/p50/p75 = 366/679/1065 TL) verilir.
- Sert tavan: toplam harcama ≤ 0,25 USD (tahmini, resmi liste fiyatı), çağrı tavanı ayrı. Her
  çağrıdan önce en kötü durum maliyeti tavana göre denetlenir; aşılacaksa koşu durur.
- Senaryolar: 2 kümede. (A) mevcut taklit seti ile aynı alanlar, (B) daha önce hiç kullanılmamış
  sorgular. Model sistemi her zaman soru sormaya ZORLANMAZ: belirgin sorgularda soru sormamak
  beklenen davranıştır.

## Tur başına otomatik ölçüler (kesin, kodla)
1. `repeat`: aynı facet + örtüşen seçenekler (≥ %50) önceki sorulmuşa göre tekrar.
2. `unnecessary`: beklenti "sorma" iken soru sorulması (belirgin sorgu).
3. `missed`: beklenti "sor" iken sorulmaması (yalnız belirsiz sorgu).
4. `wrong_facet`: sorulan facet, senaryonun kabul ettiği facet kümesinde değil.
5. Seçenek sağlığı: 2–6 seçenek (açık uçlu hariç), etiketler tekrarsız, boş değil, ≤ 40 karakter.
6. Bütçe sorusu: tutarlar `isSaneBudgetQuestion` geçer; kirli profilde katalog bandı kullanılmaz.
7. Tercih durumları: atlama sonrası aynı facet'in yeniden sorulmaması; "fark etmez" / devretme
   sonrası soru sorulmaması; serbest metinle tercih değişince eski cevabın yeniden sorulmaması.
8. Çoklu seçim: `mode=multi` yalnız birden fazla seçeneğin birlikte geçerli olabildiği sorularda
   (AI okumasıyla); tekli soruda multi → hata sayılır.

## Kabul eşikleri (geçmek için hepsi)
- Belirgin sorgularda gereksiz soru oranı ≤ %10 (B+A belirgin alt kümesi).
- Tekrar soru: 0.
- Atlama/devretme sonrası ihlal: 0.
- Yanlış facet ≤ %15 (sorulan turlar içinde).
- Seçenek sağlığı ihlali ≤ %10 (sorulan turlar içinde); geçersiz bütçe bandı: 0.
- Belirsiz sorgularda kaçırılan gerekli soru ≤ %20.
- Şema/ayrıştırma hatası (model çıktısı reddedildi) ≤ %5 ve hiçbiri sessiz yutulmamış olmalı.
- Maliyet ≤ 0,25 USD.

## AI niteliksel okuma (puanlanır, geçme koşulu değil; sorunlar kodlanıp raporlanır)
Her sorulan tur için 3 madde, 0/1/2:
- Karar katkısı: cevap öneri listesini gerçekten değiştirir mi? (0 = süs, 2 = belirleyici)
- Türkçe kalitesi: doğal, kısa, doğru ek/büyük küçük harf, yapay şablon kokusu yok.
- Seçenek anlamlılığı: birbirini dışlayan/örtüşmeyen, kapsayıcı, uydurma ürün/marka yok.
Ortalama < 1,3 olan madde "kalan sorun" olarak yazılır ve (kod/yönerge ile giderilebiliyorsa)
düzeltilir; düzeltmeden sonra AYNI eşikler yeniden ölçülmez (ikinci koşu bütçesi yok); düzeltme
yalnız birim testleri + taklit replay ile doğrulanır ve raporda "yeniden ölçülmedi" denir.

## Kapsam dışı / yapılmayacak
- Üretim etkinleştirme, merge, üretim veritabanı. Modelin soru sormaya zorlanması.
