# 0327 - Erken erişim yönetim görünümünün kaldırılması

## Karar

Lansmandan sonra (karar 0321) yönetim alanındaki erken erişim görünümleri kaldırıldı:
`/yonetim/erken-erisim` sayfası (sayaç ve başvuru listesi), Kullanıcılar sayfasındaki özet,
liste ve arama tablolarındaki sütun ve filtre, hesap ayrıntısındaki bölüm ve
`early_access.manage` yeteneği.

## Kalanlar

`early_access` ve `early_access_counter` tabloları ve kayıtları, kullanıcının kendi veri
dışa aktarımı, `early_access` hedef kitleli formlar ve geçmiş denetim kayıtlarının etiketleri.

## Gerekçe

Ürün herkese açık; liste artık büyümüyor ve yönetimde bir iş kararına girdi olmuyor.

## Reddedilen

Tabloları silmek: kayıtlar kişisel veri ve form hedef kitlesi olarak hâlâ okunuyor; silme ayrı
migration kararıdır (kural 14).
