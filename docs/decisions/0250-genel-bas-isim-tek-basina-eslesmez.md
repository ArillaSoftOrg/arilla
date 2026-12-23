# 0250 — Genel baş isim tek başına eşleşme sayılmaz

Tarih: 5 Aralık 2026. Bağlı: 0066 (fallback), 0214 (ürün türünü koruyan gevşetme).

## Sorun
Canlıda "çim biçme makinesi" araması Dyson saç kurutma makinesi standı döndürdü. Tür bilinmediği için
`head_only` adımı yalnız "makinesi" arıyordu; üç kelimeden biri tutan ürün 0,43 puanla (eşik 0,35) ilgili sayılıyordu.

## Karar
`makine(si)`, `makina(sı)`, `cihaz(ı)`, `alet(i)` genel baş isimdir:
1. Sorguda ayırt edici bir kelime varsa, ürün yalnız genel kelimeyle eşleşemez (`gradeItem`).
2. Bu kelimeler için `head_only` adımı üretilmez; 3+ kelimede en yakın niteleyiciyle (`bicme makinesi`) daraltılır.
3. Ayırt edici hiçbir eşleşme yoksa sonuç boştur (0066: alakasız ürün yerine hiçbir şey).

## Sınırlar
- İki kelimelik sorguda ("tıraş makinesi") tam eşleşme yoksa ve yazım/eş anlam adımları da bulamazsa sonuç boş döner.
- SQL kapısının döndürdüğü `exact` adımı sonuçları bu kuraldan geçmez.
- "seti" gibi başka genel kelimeler kapsam dışı. Süre etkisi ölçülmedi.

## Reddedilen
Eşiği (0,35) yükseltmek: bütün sorguları etkiler.
