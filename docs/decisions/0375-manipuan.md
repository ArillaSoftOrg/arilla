# 0375 — ManiPuan (Aşama 2)

## Karar

- MP, lig puanından ayrı ve haftalık sıfırlanmayan bir bakiyedir. Haklar sunucu kayıtlarından türetilir
  ve `mp_ledger` defterine yalnız eklenir; bakiye defter toplamıdır. Tekil hak `award_key` kısıtıyla,
  tavanlar kullanıcı başına danışma kilidi altındaki tek yazıcıyla korunur.
- Bayraklar: `MP_ENABLED=on|readonly` + `MP_USERS`; lig bayrağı da gerekir (lig MP olmadan çalışır,
  MP lig olmadan çalışmaz). Varsayılan kapalı. `readonly`: bakiye ve geçmiş görünür, yazım yok.
  `MP_STARTED_AT`: hesap ve e-posta görevleri yalnız bu andan sonraki olaylara ödenir.
- Katılımdan önceki hareket ödenmez.
- Kaynağı olmayan görev gösterilmez: alışveriş tercihi, mobil ilk kullanım, koleksiyon, moderasyon
  gerektiren katkılar, onaylı hata ve satın alma başarımları. Davet ve ödül kullanımı Aşama 3'tür.

## Gerekçe

Türetme, kaçan kancayı ve tekrar çalışmayı kendiliğinden güvenli kılar; ayrı olay hattı gerekmez.

## Reddedilen alternatif

Her eylemde doğrudan bakiye artırmak (tekrar ve yarışta çift ödeme, denetlenemez bakiye).

## Geri alma

`MP_ENABLED` kaldırılır ya da `readonly` yapılır; tablolar ve defter kalır.
