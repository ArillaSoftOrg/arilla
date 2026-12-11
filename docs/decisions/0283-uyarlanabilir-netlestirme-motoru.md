# 0283 — Uyarlanabilir netleştirme motoru (taslak)

Durum: taslak (aşama 0). Bayrak: `CHAT_CLARIFY_V2` (varsayılan kapalı).

## Karar
Soru sorma kararı tek noktada verilir: mevcut `decideClarification` (clarification/policy.ts)
çekirdeği genişler; yorumlayıcının sorusu, modelin önerisi, katalog sorusu ve (araştırma açık
kullanıcıda) yönlendiricinin sorusu aynı aday havuzuna girer. Yeni bağımsız karar verici, yeni
model çağrısı ve kategori→soru tablosu YOKTUR. Tercih defteri (ledger) konuşmadan türetilir:
cevaplanan, atlanan ve devredilen ("fark etmez") facet'ler aynı konuda yeniden sorulmaz.

## Gerekçe (ölçüldü)
Taban yeniden oynatma (`clarification/eval/replay-baseline.test.ts`, 14 senaryo, 28 tur, sahte
model): bugünkü kapı 12 turu doğru yapıyor; 6 turda yanlış facet (model tür/amaç önerse de önce
bütçe soruluyor), 10 turda gerekli ikinci aşama sorusu kaçıyor. Kapı yalnız yeni konuda çalışıyor;
cevap/atlama facet bazında izlenmiyor. Üretim katalog profillerinde öznitelik yok ve marka doluluğu
~0; bütçe bantları katalogdan her zaman güvenilir türetilemez.

## Reddedilen
- Kategoriye özel soru tabloları (bakım yükü, kategori dışına taşmaz).
- Yönlendiriciyi (0275) ayrı karar olarak bırakmak (çift karar sorunu).
- Ayrı "need" slotları (0262'de reddedilmişti).

## Aşamalar
0 taban ölçüm · 1 ledger · 2 sözleşme v2 · 3 tek karar noktası · 4 seçenek güveni · 5 soru paneli · 6 kalibrasyon ve kanarya.
