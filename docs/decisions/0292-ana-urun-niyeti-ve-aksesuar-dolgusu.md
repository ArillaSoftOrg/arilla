# 0292 — Ana ürün niyeti: eski sorgu geri gelmesin, aksesuarla doldurulmasın

Durum: kabul. Canlı gözlem: `iphone → iPhone 15 serisi → bilgisayar → Oyun → bilgisayar → telefon` sohbetinde
son tur 5 ürün döndü, hepsi kablo/adaptör/şarj/kılıf; hiç telefon yoktu.

## Kök neden (üç katman, canlı veritabanı + gerçek model ile doğrulandı)

1. **Yorumlayıcı:** "telefon" yazıldı; model `previous_intents` içindeki eski sorguyu ("iPhone 15 serisi") geri
   getirdi (marka boş, kategori "cep telefonu"). Kullanıcı dönüş ifadesi kullanmamıştı.
2. **Metin kapısı:** "serisi" zorunlu belirteç oldu. Katalogda "iphone 15" geçen 10.005 üründen yalnız 239'u
   "seri" içeriyor ve satıcılı olanlar yalnız "… Serisi Uyumlu" aksesuar/adaptör; gerçek telefon başlıkları
   ("Apple iPhone 15 128 GB") "serisi" içermez. Tam sorgu aksesuar buldu, bu yüzden fallback hiç çalışmadı.
3. **Doldurma:** aksesuar kademesi (0197/0225) yalnız sıralar; havuzda hiç ana ürün yoksa aksesuarlar
   listeyi doldurur, yeterli ana ürün varken de kademe-2 satırlar listede kalabilir.

## Karar

- `interpreter.ts` `resurrectsOldQuery`: dönüş ifadesi yokken, model önceki bir niyetin sorgusunu birebir
  döndürüyor ve kullanıcı metniyle hiç sözcük paylaşmıyorsa yazılan metin yeni bağımsız konunun sorgusudur
  (`new_independent` + `reset`; marka/nitelik `dropUnstatedFilters` ile düşer).
- `parse-query.ts`: "seri/serisi/serisinde/serisindeki/serisinden/serileri" bağlaç sözcüğüdür (0176 deseni);
  zorunlu metne girmez.
- `fallback/pipeline.ts` `isAccessoryTitle` seçeneği (mevcut kural paketi `accessoryGuardFor`, yeni sistem yok):
  ana ürün aramasında bir adımın tüm sonuçları aksesuarsa adım sonuçsuz sayılır (fallback sürer, hiçbiri ana ürün
  bulamazsa liste boş döner); sayfada ≥6 ana ürün varsa aksesuar kademesi satırlar listeden çıkar. Aksesuar
  istenen sorgularda (`guard` false) davranış değişmez.
- `contract.ts`: "Farklı bir konuya, X'e geçiyorum" gibi hedefli geçiş cümleleri de süzülür.
- `CLAUDE.md`: AI sohbet kabulü gerçek `/sohbet` arayüzünde, gerçek modelle yapılır (kalıcı standart).

## Reddedilen

- Prompt'a "eski sorguyu getirme" yazmak ya da "serisi"yi negatif kelime listesine eklemek: modele ve tek bir
  sözcüğe bağımlı, bir sonraki sözcükte yeniden bozulur.
- Kategoriyi sert filtre yapmak: kategori ipucu bilerek yumuşak (0190).

## Açık

- "Soğutucu stand", "kulaklık dönüştürücü" gibi sınıflar kural paketinde yok; yeni kural sürümü gerekir (0225
  süreci, parite fixture) ve ayrı etkinleştirilir.
