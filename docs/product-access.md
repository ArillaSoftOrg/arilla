# Ürün erişim kapısı (kaldırıldı)

Karar 0321: lansman yapıldı. `PRODUCT_ACCESS` bayrağı artık okunmaz;
`isProductOpen()` ve `canAccessProduct()` her zaman `true` döner
(`packages/core/src/access/product-access.ts`). Erken erişim landing'i ve
`/erken-erisim` kaldırıldı; `/erken-erisim` kalıcı olarak `/`'e yönlenir.
Kapıya bağlı ölü dalların temizliği için bkz. `docs/decisions/0321-erken-erisim-sayfasinin-kaldirilmasi.md`.
