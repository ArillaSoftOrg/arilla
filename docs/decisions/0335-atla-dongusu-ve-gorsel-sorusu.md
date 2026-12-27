# 0335: "Atla" döngüsü ve görsel aramada engellemeyen soru

## Karar

- "Atla" turunda soru sorulmaz; arama sürer.
- Atlama ya da seçenek cevabından doğan arama yeni konu sayılmaz (`refine`): soru defteri ve sayacı
  sıfırlanmaz. İlişki sorusu (0199) hariç.
- Görselli turda modelin kendi turu aramaysa ve soru kritik değilse (`importance` < 0,9) sonuçlar
  gösterilir, soru isteğe bağlı kart olarak kalır (0308 Ek 1'in görsel istisnası daraldı).
- Yalnız görsel gönderilen mesajın yer tutucu metni arama sorgusuna eklenmez.

## Gerekçe

Model atlamadan sonraki turu "yeni konu" işaretleyince defter ve soru sayacı sıfırlanıyor, aynı soru
tekrar soruluyordu. Fotoğrafla aramada ise kullanıcı sonuç görmeden soruyla karşılaşıyordu.

## Reddedilen alternatif

Görselli turlarda soruyu tümüyle kaldırmak: model "clarify" dediğinde (neyin arandığı belirsiz) soru
hâlâ gerekli.
