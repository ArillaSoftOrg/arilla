# 0362 — Benzer görünen kelime: "termos" termostat değildir

**Tarih:** 30 Aralık 2026 · **Durum:** kabul edildi, dağıtım sonrası üretim ölçümü bekliyor · **Migration:** yok ·
**Geri alma:** `SEARCH_TYPE_FIT=off` (karar 0351 ile ortak)

## Sorun

Sohbette "600 TL altında termos" termostat ve sıcaklık sensörü listeledi (30 Aralık, canlı). Metin kapısı
kelimeleri benzerlikle (eşik 0,5) kabul eder: "termos"/"termostat" 0,55, "thermos"/"thermostat" 0,58.
Tür denetimi kategorisi boş ve başka tür adlandırmayan ürünü uygun sayıyordu.

## Karar

Aranan tür başlıkta kelime olarak geçmiyor, yalnız daha uzun başka bir kelimenin başı olarak geçiyorsa ve
ürünün kategorisi türü doğrulamıyorsa ürün elenir. Türkçe çekim ve yapım ekleri ("termosu", "kabanlık")
aynı kelime sayılır. `typeFit` ve `typeFitSql` birlikte uygular. Ürüne özel liste yoktur.

## Reddedilen alternatifler

- Benzerlik eşiğini yükseltmek ya da aday kökünü uzatmak: bütün aramaların kapsamını etkiler.
- Yalnız geriye indirmek: gerçek ürün azsa termostatlar yine listede kalır.

## Bilinen sınırlar

- Yabancı dilde bitişik yazım ("Thermoskanne") kategorisi doğrulamıyorsa elenir.
- Türü tanınmayan sorguda denetim yoktur.

## Ölçüm

Dondurulmuş katalogda tek fark: "elbise" aramasından alakasız "Dressing Table" rafı çıkar. Kapı yine de
`secondary10` gerilemesi bildirdi, çünkü oran dönen sonuç sayısına bölünür (2/6 → 2/5). Kullanıcı onayıyla (30 Aralık) tabanın yalnız "elbise" satırı güncellendi.
Üretimde "sonra" ölçümü dağıtımdan sonra alınacak.
