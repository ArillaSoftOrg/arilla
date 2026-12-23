"""Kategori kurallari ve arama yuzeyleri (karar 0133). SAF veri; yollar 0089 agacindadir.

Kural: bir ya da daha fazla hedef yol + guven + ifadeler (+ dislayan ifadeler).
- Ayni kural hem kaynak kategori adina ("Phone Bags & Cases", "Telefon Kılıfı") hem urun
  basligina uygulanir; `source_only` kurallari ("Tools", "Home & Garden") baslikta YOK sayilir.
- Birden fazla yol (or. "T-Shirt" -> kadin/erkek ust giyim): `context` kurallari ("Women",
  "Men's", "Kadın") secer; secilemezse ortak ata (LCA) kullanilir ya da inceleme bekler.
- Dislayan ifade metnin HERHANGI bir yerinde gecerse kural eslesmez ("phone case" kuralini
  "airpods" dislar). Ingilizce cogul eki iki tarafta da kirpilir (`text.words`).
- `*` ile biten kelime onektir (en az 3 harf): `kilif*` -> kilifi, kiliflari.
- `cue` kurallari (karar 0138) yalnizca baslikta, yalnizca CELISKI olcmek icindir: "car",
  "garden", "plug" bir urunu kategoriye ATAMAYA yetmez ama kaynak "Kitchen" derken basligin
  baska bir alana ait oldugunu gosterir. Aday uretmez.
- Parca/aksesuar kaynak bolumu ("Laptop Parts & Accessories") `DEVICE_PATHS` icindeki bir
  cihaz kategorisine eslenmez (karar 0138): aksesuar dali varsa oraya, yoksa zayif ust dala.

Bir kurali degistirmek siniflandirma sonucunu degistirir: `RULE_VERSION` artirilir ve
`tests/classify_regression.json` yeniden dogrulanir (CLAUDE.md: regresyon seti zorunlu).
"""

from __future__ import annotations

from dataclasses import dataclass

#: Kural kumesinin surumu. Kontrol noktasi ve `product_classification.rule_version` bunu tasir.
#: 2 (karar 0138): parca/aksesuar kaynak bolumu cihaz kategorisine eslenmez; baslik kaynakla
#: celisirse inceleme (ya da guclu baslik kaniti); `cue` kurallari.
#: 3 (karar 0139): guc/batarya, elektrik tesisati, olcum, alet yedek parca, endustriyel,
#: bebek arabasi, mangal dallari (migration 0091); endustriyel kaynak eslemeleri.
#: 4 (karar 0141): tekne/deniz, banyo ve vucut, masa/kart oyunlari dallari (migration 0094);
#: cinsiyet celiskisi, parca numarasi celiskisi, basliktaki anahtar kelime yigini, urun turu
#: (ambalaj, hijyen, cihaz) kurallari.
#: 5 (karar 0142): spor/seyahat cantasi dali (migration 0095), karisik koku kovasi zayif kaynak,
#: aksesuar dalinda ana urun (bebek arabasi) dogrulamasi, ambalaj/kullanim amaci ayrimi.
#: 6: supurge dali aksesuar eslemesi daraltildi ("HEPA Filtreli", "Toz Torbasiz", "fircali"
#: ana urunu artik elemez; "fan motoru" parcasi elenir).
#: 7: HB inceleme kuyrugu duzeltmeleri: telefon/dizustu/masaustu model adlari, MacBook+adaptor,
#: mini fan, Airwrap basligi, evcil hayvan su pinari, borcam, whey, islak havlu, dermokozmetik.
#: 8: HB kor etiketleme (286 urun) duzeltmeleri: bebek bezi markalari + islak havlu, IKEA ev
#: urunu yan kelime dislamalari, "pelu" kok hatasi, spor ayakkabi modelleri, wifi adaptoru,
#: akvaryum/notebook/hiking/damatlik/magsafe yan kelime dislamalari, dermokozmetik markalari.
RULE_VERSION = 11

#: Bu guvenin altindaki karar urune YAZILMAZ; urun 'review' ile bekler.
APPLY_MIN_CONFIDENCE = 80


@dataclass(frozen=True)
class Rule:
    paths: tuple[str, ...]
    confidence: int
    phrases: tuple[str, ...]
    exclude: tuple[str, ...] = ()
    source_only: bool = False
    #: Yalnizca cok yollu kurallari ayirmak icin baglam (cinsiyet); kendisi aday degildir.
    context: bool = False
    #: Yalnizca baslikta alan isareti (karar 0138); aday degildir, celiski olcer.
    cue: bool = False


#: Baslikta bunlar varsa "SSD / HDD" kapasite bilgisidir, urun depolama aygiti degildir.
SYSTEM_SIGNALS = ("intel", "ryzen", "core i3", "core i5", "core i7", "core i9", "core ultra",
    "celeron", "freedos", "free dos", "windows", "macbook", "laptop", "notebook", "bilgisayar*",
    "mini pc", "all in one", "hazir sistem", "pc", "rtx*", "geforce", "i3", "i5", "i7", "i9", "u5", "u7",
    "ultra 5", "ultra 7", "ultra 9", "ubuntu", "w11*", "oem seti", "cpu", "mac mini", "vivobook",
    "ideapad", "thinkpad", "thinkbook", "zenbook")
#: Dizustu ilanindaki "+ canta" hediyesi ya da "Notebook" kelimesi urunu canta/defter yapmaz.
#: Tam bilgisayar ilani isaretleri: parca/klavye kelimesi gecse de urun o parca degildir.
WHOLE_PC = ("ssd", "freedos", "free dos", "windows", "w11*", "masaustu bilgisayar*", "hazir sistem",
    "mini pc")
SPEC_SIGNALS = ("ssd", "freedos", "free dos", "windows", "w11*")


def R(
    paths: str | tuple[str, ...],
    confidence: int,
    phrases: tuple[str, ...] | list[str],
    exclude: tuple[str, ...] | list[str] = (),
    *,
    source_only: bool = False,
    context: bool = False,
    cue: bool = False,
) -> Rule:
    return Rule(
        paths=(paths,) if isinstance(paths, str) else tuple(paths),
        confidence=confidence,
        phrases=tuple(phrases),
        exclude=tuple(exclude),
        source_only=source_only,
        context=context,
        cue=cue,
    )


KADIN = "moda/kadin-giyim"
ERKEK = "moda/erkek-giyim"


def _both(leaf: str) -> tuple[str, str]:
    return (f"{KADIN}/{leaf}", f"{ERKEK}/{leaf}")


# fmt: off
KIDS = ("baby", "kids", "kid", "children", "child", "toddler", "boys", "girls", "bebek*",
        "cocuk*")
PETS = ("dog", "cat", "pet", "kopek*", "kedi*", "evcil*")
SHOE_PARTS = (
    "shoe rack", "shoe cabinet", "shoe organizer", "shoe box", "shoe cover", "shoe cleaner",
    "shoe brush", "shoelace", "shoe lace", "insole", "insoles", "shoe horn", "shoe tree",
    "shoe stretcher", "ayakkabilik*", "tabanlik*", "ayakkabi bag*", "doll",
)
WEAR_PARTS = ("strap", "band", "case", "cover", "film", "charger", "kordon*", "kayis*",
              "kilif*", "sarj*")

RULES: tuple[Rule, ...] = (
    # --- baglam: cinsiyet -----------------------------------------------------------
    R(KADIN, 0, ("women", "woman", "womens", "ladies", "lady", "female", "kadin*", "bayan*"),
      context=True),
    R(ERKEK, 0, ("men", "man", "mens", "male", "erkek*"), context=True),
    # --- AliExpress ana/ara kategorileri (yalniz kaynak adi) -------------------------
    R("elektronik", 80, ("consumer electronics", "home audio video"), source_only=True),
    R("ev-yasam", 72, ("home garden",), source_only=True),
    R("ev-yasam/yapi-market", 75, ("home improvement",), source_only=True),
    R("ev-yasam/yapi-market", 80, ("tools",), ("tool parts",), source_only=True),
    # Satici cop kovalari (karar 0139): "Measurement & Analysis Instruments", "Electrical Equipment
    # & Supplies", "Power Tool Parts", "Industrial & Business" icine her sey konur (kahve yazicisi,
    # motor kaputu, kurutma makinesi). Zayif kaynak: baslik dali dogrulamadikca YAZILMAZ.
    R("ev-yasam/yapi-market/endustriyel", 75, ("industrial business",), source_only=True),
    R("ev-yasam/yapi-market/olcum-aletleri", 75, ("measurement analysis instruments",),
      source_only=True),
    R("ev-yasam/yapi-market/elektrik-tesisati", 75, ("electrical equipment supplies",),
      source_only=True),
    R("ev-yasam/yapi-market/alet-yedek-parca", 75, ("power tool parts accessories",),
      source_only=True),
    # "Tools > Tool Parts" AliExpress'in karisik kovasi (motor, arac, makine parcasi; karar 0138):
    # yalniz baslik dogrularsa.
    R("ev-yasam/yapi-market", 70, ("tool parts",), source_only=True),
    R("ev-yasam/yapi-market/hirdavat", 85, ("hardware",), source_only=True),
    R("moda/ayakkabi/topuklu", 88, ("pumps",), source_only=True),
    R("oto-bahce/oto-aksesuar", 88,
      ("interior accessories", "exterior accessories", "seat covers", "seat cover"),
      source_only=True),
    R("elektronik/guc-batarya/batarya", 88, ("batteries",), source_only=True),
    R("elektronik", 80, ("elektronik",)),
    R("ev-yasam", 80, ("ev yasam",)),
    R("moda", 80, ("fashion", "moda")),
    # "Food" yalniz kaynak adi: baslikta "Food Safe", "Food Grade", "Food Truck" gecer.
    R("supermarket", 85, ("food",), source_only=True),
    R("supermarket", 85, ("supermarket", "market urun*"), ("display", "cart", "trolley", "shelf")),
    # --- Elektronik / Telefon ---------------------------------------------------------
    R("elektronik/telefon", 88, ("phones telecommunications", "phone telecommunication")),
    R("elektronik/telefon/cep-telefonu", 90,
      ("mobile phone", "cell phone", "cellphone", "smartphone", "cep telefon*",
       "akilli telefon*"),
      ("case", "cover", "holder", "stand", "screen protector", "charger", "cable", "lens",
       "mount", "strap", "film", "tempered", "glass", "bag", "pouch", "toy", "dummy", "sticker",
       "skin", "part", "lcd", "battery", "housing", "flex", "accessories", "accessory",
       "accessorie", "kilif*", "tutucu*", "sarj*", "kablo*", "koruyucu*", "aksesuar*", "yedek*",
       "lamp", "light", "projector", "watch", "gimbal", "tripod", "game controller", "gamepad",
       "cooler", "fan")),
    R("elektronik/telefon/aksesuar", 88,
      ("mobile phone accessories", "phone accessories", "mobile phone parts",
       "telefon aksesuar*")),
    R("elektronik/telefon/aksesuar/kilif", 90,
      ("phone case", "phone bag", "phone bags cases", "phone cover", "case for iphone",
       "case for samsung", "case for xiaomi", "case for redmi", "case for huawei",
       "case for galaxy", "case for poco", "case for oppo", "case for realme", "case for vivo",
       "case for honor", "cover for iphone", "cover for samsung", "iphone case", "samsung case",
       "galaxy case", "magsafe case", "flip case", "wallet case", "bumper case",
       "shockproof case", "telefon kilif*", "kilif*"),
      ("airpod", "airpods", "earphone", "headphone", "earbud", "watch", "tablet", "ipad",
       "laptop", "macbook", "glasses", "pencil", "camera", "kindle", "keyboard", "key",
       "guitar", "pillow", "cushion", "sofa", "chair", "seat", "steering", "car", "passport",
       "suitcase", "luggage", "yastik*", "koltuk*", "nevresim*", "tablet*", "kulaklik*",
       "laptop*", "bilgisayar*", "gozluk*", "pasaport*", "kimlik*", "kamera*", "saat*",
       "yorgan*", "minder*", "bavul*", "valiz*", "araba*", "arac*", "oto", "direksiyon*",
       "ped*", "bebek*")),
    R("elektronik/telefon/aksesuar/ekran-koruyucu", 90,
      ("screen protector", "tempered glass", "protective glass", "hydrogel film",
       "lens protector", "privacy glass", "ekran koruyucu*", "kirilmaz cam*", "temperli cam*",
       "nano cam*"),
      ("watch", "tablet", "ipad", "laptop", "macbook", "car", "gps", "saat*", "tablet*",
       "laptop*", "arac*", "camera", "kamera*")),
    R("elektronik/telefon/aksesuar/sarj-kablo", 88,
      ("charger", "charging cable", "usb cable", "type c cable", "usb c cable",
       "lightning cable", "data cable", "fast charging", "wireless charger", "charging station",
       "charging dock", "gan charger", "car charger", "sarj cihaz*",
       "sarj aleti", "sarj kablo*", "hizli sarj*", "usb kablo*", "data kablo*",
       "kablosuz sarj*", "sarj adaptor*", "sarj istasyon*"),
      ("laptop", "notebook", "electric scooter", "drill", "toothbrush", "shaver", "razor",
       "vacuum", "jump starter", "solar panel", "ebike", "bike", "golf", "drone", "toy",
       "power tool", "battery charger", "18650", "aa battery", "aaa battery", "makita",
       "dewalt", "dis fircasi", "tiras*", "supurge*", "matkap*", "case", "kilif*",
       "charging case")),
    R("elektronik/telefon/aksesuar/powerbank", 90,
      ("power bank", "powerbank", "portable charger", "harici batarya*", "tasinabilir sarj*"),
      ("case", "kilif*")),
    R("elektronik/telefon/aksesuar/tutucu", 88,
      ("phone holder", "phone stand", "phone mount", "ring holder", "phone grip", "popsocket",
       "selfie stick", "telefon tutucu*", "telefon stand*", "selfie cubu*"),
      ("case", "kilif*")),
    # --- Elektronik / Ses -------------------------------------------------------------
    R("elektronik/ses", 85, ("portable audio video", "ses sistem*")),
    R("elektronik/ses/kulaklik", 90,
      ("earphone", "earphones", "headphone", "headphones", "headset", "earbuds", "earbud",
       "in ear monitor", "iem", "kulaklik*"),
      ("case", "cover", "holder", "stand", "hook", "hanger", "cushion", "ear pad", "earpad",
       "ear tip", "eartip", "tips", "replacement", "cable", "adapter", "splitter", "pouch",
       "box", "sticker", "kilif*", "stand*", "aski*", "kablo*", "ped*", "yastig*", "part",
       "battery", "accessories", "accessorie", "accessory", "foam", "aksesuar*", "protective",
       "skin", "charging case", "earmuff", "hearing", "sleep mask")),
    R("elektronik/ses/kulaklik/kablosuz", 90,
      ("wireless earphone", "wireless earphones", "wireless headphone", "wireless headphones",
       "wireless earbuds", "wireless earbud", "wireless headset", "bluetooth earphone",
       "bluetooth earphones", "bluetooth headphone", "bluetooth headphones",
       "bluetooth headset", "bluetooth earbuds", "tws", "true wireless", "bone conduction",
       "open ear", "kablosuz kulaklik*", "bluetooth kulaklik*"),
      ("gaming", "gamer", "oyuncu*", "case", "cover", "holder", "stand", "hook", "cushion",
       "ear pad", "earpad", "ear tip", "eartip", "replacement", "pouch", "sticker", "kilif*",
       "ped*", "part", "battery", "skin", "charging case", "accessories", "accessorie")),
    R("elektronik/ses/kulaklik/oyuncu", 90,
      ("gaming headset", "gaming headphone", "gaming headphones", "gaming earphone",
       "gaming earphones", "gaming earbuds", "gamer headset", "oyuncu kulaklig*",
       "oyuncu kulaklik*", "gaming kulaklik*"),
      ("stand", "holder", "hook", "hanger", "cushion", "ear pad", "earpad", "replacement",
       "stand*", "aski*", "ped*")),
    R("elektronik/ses/kulaklik/kablolu", 88,
      ("wired earphone", "wired earphones", "wired headphone", "wired headphones",
       "wired headset", "kablolu kulaklik*"),
      ("bluetooth", "wireless", "tws", "kablosuz*", "case", "kilif*")),
    R("elektronik/ses/hoparlor", 88,
      ("speaker", "speakers", "bluetooth speaker", "soundbar", "sound bar", "subwoofer",
       "hoparlor*", "ses bombasi"),
      ("car", "speaker cable", "speaker stand", "speaker grill", "speaker grille", "speaker ring",
       "speaker wire", "mount",
       "bracket", "mesh", "phone", "earphone", "headphone", "arac*", "oto", "case", "kilif*",
       "headset", "part")),
    R("elektronik/ses/mikrofon", 88,
      ("microphone", "microphones", "lavalier", "mikrofon*"),
      ("stand", "arm", "windscreen", "foam", "holder", "shock mount", "cable", "adapter",
       "headset", "headphone", "earphone", "earbud", "kulaklik*", "camera", "phone")),
    # --- Elektronik / Bilgisayar ------------------------------------------------------
    R("elektronik/bilgisayar", 85, ("computer office", "computer peripherals", "bilgisayar")),
    # Trendyol yaprak adlari ("Oyuncu Masaüstü Bilgisayarı", "All-in-One Monitor PC"): ek almis
    # biçimler kaynakta eslesmiyordu. Yalniz kaynak adi; baslikta "all in one" cok genel.
    R("elektronik/bilgisayar", 85,
      ("masaustu bilgisayar*", "all in one monitor pc", "monitor pc"), source_only=True),
    R("elektronik/bilgisayar", 85,
      ("freedos", "free dos", "mini pc", "oyun bilgisayari", "masaustu bilgisayari", "hazir sistem"),
      ("canta*", "kilif*", "stand*", "sogutucu*", "adaptor*", "klavye*", "mouse")),
    R("elektronik/telefon/cep-telefonu", 90, ("garantili telefon*",), source_only=True),
    R("elektronik/bilgisayar/dizustu", 90,
      ("laptop", "laptops", "notebook computer", "notebook pc", "ultrabook",
       "dizustu bilgisayar*", "laptop computer", "tasinabilir bilgisayar*", "oyuncu bilgisayari",
       "macbook air", "macbook pro", "macbook neo", "vivobook", "ideapad", "thinkpad", "zenbook"),
      ("bag", "sleeve", "case", "stand", "cooling pad", "cooler", "sticker", "skin",
       "keyboard", "charger", "adapter", "battery", "screen", "lcd", "hinge", "fan", "table",
       "desk", "backpack", "lock", "cover", "canta*", "kilif*", "stand*", "sogutucu*", "sarj*",
       "adaptor*", "tray", "pillow", "lap desk", "mouse", "hub", "dock", "docking", "toy")),
    R("elektronik/bilgisayar/tablet", 88,
      ("tablet", "tablets", "tablet pc", "ipad", "android tablet", "tablet bilgisayar*"),
      ("case", "cover", "stand", "holder", "screen protector", "film", "pen", "stylus",
       "keyboard", "drawing tablet", "graphic tablet", "vitamin", "supplement",
       "effervescent", "dishwasher", "cleaning", "kilif*", "kalem*", "stand*", "tutucu*",
       "koruyucu*", "kids", "learning", "writing tablet", "lcd writing", "pill", "toilet",
       "tablet press")),
    R("elektronik/bilgisayar/klavye-mouse", 88,
      ("keyboard", "keyboards", "mouse", "mice", "gaming mouse", "wireless mouse",
       "mechanical keyboard", "keycap", "keycaps", "mouse pad", "mousepad", "klavye*"),
      ("piano", "musical", "midi", "electronic organ", "mouse trap", "mousetrap", "rat",
       "mickey", "minnie", "toy", "tablet case", "ipad case", "case for ipad", "fare kapan*",
       "piyano*", "playmat", "play mat", "tcg", "ccg", "trading card", "card game",
       "board game") + WHOLE_PC),
    R("elektronik/bilgisayar/depolama", 88,
      ("usb flash drive", "flash drive", "pendrive", "pen drive", "memory card", "micro sd",
       "sd card", "tf card", "ssd", "hard drive", "hdd", "external hard", "nvme",
       "usb bellek*", "hafiza kart*", "harici disk*", "flash bellek*"),
      ("card reader", "camera", "case", "kilif*") + SYSTEM_SIGNALS),
    R("elektronik/bilgisayar/bilesen", 88,
      ("graphics card", "video card", "motherboard", "ddr4 ram", "ddr5 ram", "ddr4 memory",
       "ddr5 memory", "desktop ram", "laptop ram", "cpu cooler", "computer case", "pc case",
       "atx power supply", "thermal paste", "ekran kart*", "anakart*", "islemci"), WHOLE_PC),
    R("elektronik/bilgisayar/ag", 88,
      ("wifi router", "wi fi router", "wireless router", "router", "network switch",
       "ethernet cable", "wifi extender", "wifi repeater", "access point", "modem",
       "network card", "wifi adapter", "ag kablo*", "modem*", "menzil genisletici*"),
      ("wood", "trimmer", "milling", "cnc", "bit", "bits", "drill", "plunge")),
    R("elektronik/bilgisayar/aksesuar", 85,
      ("laptop stand", "laptop bag", "laptop sleeve", "laptop cooling pad", "usb hub",
       "docking station", "webcam", "web camera", "laptop charger", "laptop adapter",
       "monitor arm", "monitor stand", "notebook stand", "laptop stand*", "usb cogaltici*",
       "laptop canta*", "laptop kilif*", "laptop sogutucu*")),
    # --- Elektronik / Giyilebilir -----------------------------------------------------
    R("elektronik/giyilebilir", 85,
      ("wearable devices", "smart electronics wearable", "giyilebilir teknoloji*")),
    R("elektronik/giyilebilir/akilli-saat", 90,
      ("smart watch", "smartwatch", "smart watches", "akilli saat*", "gps watch"),
      WEAR_PARTS + ("screen protector", "stand", "holder", "charging cable", "dock",
                    "bracelet replacement")),
    R("elektronik/giyilebilir/akilli-bileklik", 90,
      ("smart band", "smart bracelet", "smart wristband", "fitness tracker",
       "activity tracker", "akilli bileklik*"),
      ("strap", "replacement", "case", "film", "charger", "kordon*", "kayis*", "band for",
       "strap for", "sarj*", "kilif*")),
    R("elektronik/giyilebilir/kordon", 88,
      ("watch band", "watch strap", "watchband", "strap for apple watch",
       "band for apple watch", "strap for samsung", "strap for huawei", "strap for xiaomi",
       "strap for amazfit", "strap for garmin", "strap for mi band", "milanese loop",
       "sport loop", "silicone strap", "replacement strap", "nylon strap", "band strap",
       "akilli saat kordon*", "saat kordon*", "kordon*", "saat kayis*"),
      ("guitar", "camera strap", "phone strap", "bag strap", "bag", "lanyard", "gitar*",
       "kamera*", "canta*")),
    # --- Elektronik / Kamera ----------------------------------------------------------
    R("elektronik/kamera", 88,
      ("camera photo", "digital camera", "instant camera", "dslr", "mirrorless camera",
       "fotograf makine*", "dijital kamera*", "fotograf kamera*"),
      ("lens protector", "phone", "bag", "case", "strap", "tripod", "battery", "charger",
       "toy", "kilif*", "canta*", "security", "surveillance", "dash", "car", "kids")),
    R("elektronik/kamera/aksiyon-kamerasi", 88,
      ("action camera", "action video camera", "sports camera", "gopro", "insta360",
       "aksiyon kamera*"),
      ("mount", "case", "housing", "battery", "charger", "strap", "holder", "accessories",
       "accessorie", "accessory", "tripod", "bag", "kit", "for gopro", "kilif*", "aparat*")),
    R("elektronik/kamera/guvenlik-kamerasi", 88,
      ("security camera", "surveillance camera", "surveillance cameras", "ip camera", "cctv",
       "wifi camera", "doorbell camera", "video doorbell", "guvenlik kamera*", "ip kamera*"),
      ("dummy", "sticker", "sign", "bracket", "mount", "cable")),
    R("elektronik/kamera/aksesuar", 85,
      ("camera bag", "camera strap", "tripod", "camera lens", "lens filter", "camera battery",
       "gimbal", "ring light", "softbox", "light stand", "fotograf aksesuar*", "tripod*",
       "kamera aksesuar*"),
      ("phone case", "toy")),
    R("elektronik/kamera/drone", 88,
      ("drone", "drones", "quadcopter", "fpv drone", "drone*"),
      ("propeller", "battery", "charger", "bag", "case", "motor", "landing gear", "part",
       "toy", "parts", "kids", "pervane*", "batarya*", "canta*")),
    # --- Elektronik / TV, Oyun, Bilesen, Akilli ev -----------------------------------
    R("elektronik/tv-goruntu", 85,
      ("television", "smart tv", "led tv", "oled tv", "qled tv", "televizyon*"),
      ("tv box", "tv stick", "remote", "remote control", "wall mount", "tv stand",
       "tv bracket", "antenna", "tv cabinet", "tv unit", "sehpa*", "kumanda*",
       "duvar aparat*", "cable", "hdmi", "kilif*", "cover", "unite*", "dolab*", "led strip",
       "backlight")),
    R("elektronik/tv-goruntu/projeksiyon", 88,
      ("projector", "mini projector", "projection screen", "projeksiyon*", "projektor*"),
      ("star projector", "galaxy projector", "night light", "laser light", "stage light",
       "logo projector", "car door", "starry", "aurora", "moon", "sky projector", "lamp",
       "lamba*", "gece lamba*", "yildiz*", "isik*")),
    R("elektronik/tv-goruntu/medya-oynatici", 88,
      ("tv box", "android tv box", "tv stick", "media player", "streaming stick",
       "set top box", "tv kutu*", "medya oynatici*", "android tv kutu*"),
      ("remote control", "kumanda*", "case", "kilif*")),
    R("elektronik/oyun", 88, ("video games", "video game", "oyun konsol aksesuar*")),
    R("elektronik/oyun/konsol", 88,
      ("game console", "video game console", "handheld console", "retro game console",
       "handheld game console", "oyun konsol*"),
      ("case", "bag", "cover", "stand", "charger", "skin", "sticker", "fan", "cooling",
       "kilif*", "canta*", "stand*", "screen protector")),
    R("elektronik/oyun/aksesuar", 88,
      ("gamepad", "game controller", "joystick", "controller for ps4", "controller for ps5",
       "controller for switch", "controller for xbox", "racing wheel", "gaming chair",
       "gamepad*", "joystick*", "oyun kol*", "oyuncu koltu*"),
      ("phone case",)),
    R("elektronik/bilesen", 88,
      ("electronic components supplies", "electronic components", "electronic component",
       "active components", "passive components", "arduino", "raspberry pi",
       "development board", "sensor module", "relay module", "esp32", "esp8266", "resistor",
       "capacitor", "transistor", "integrated circuit", "breadboard", "dc dc converter",
       "step down module", "buck converter", "ic chip")),
    R("elektronik/akilli-ev", 88,
      ("smart home", "smart plug", "smart switch", "smart socket", "zigbee", "smart lock",
       "smart curtain", "akilli priz*", "akilli ev*", "akilli anahtar*", "akilli kilit*"),
      ("phone case", "kilif*")),
    # --- Ev / Yasam -------------------------------------------------------------------
    R("ev-yasam/mutfak", 88,
      ("kitchen dining bar", "kitchen dining", "kitchenware", "kitchen tools",
       "kitchen gadgets", "kitchen accessories", "kitchen supplies", "mutfak gerec*",
       "mutfak urun*", "mutfak aksesuar*"),
      ("kitchen faucet", "kitchen cabinet", "kitchen sink", "kitchen scale")),
    R("ev-yasam/mutfak/kahve-ekipmanlari", 90,
      ("coffee maker", "coffee machine", "espresso machine", "coffee grinder",
       "coffee filter", "coffee tamper", "french press", "moka pot", "pour over",
       "coffee dripper", "milk frother", "coffeeware", "coffee tea tools", "coffee tools",
       "coffee scale", "coffee capsule", "espresso", "kahve makine*", "kahve degirmen*",
       "turk kahvesi makine*", "cezve*", "kahve filtre*", "kahve ekipman*", "kahve demleme*",
       "sut kopurtucu*", "barista"),
      ("coffee table", "coffee beans", "sehpa*", "coffee color", "coffee colour")),
    R("ev-yasam/mutfak/pisirme-gerecleri", 88,
      ("cookware", "frying pan", "non stick pan", "nonstick pan", "grill pan", "saute pan",
       "crepe pan", "egg pan", "pancake pan", "cooking pot", "soup pot", "stock pot",
       "milk pot", "bakeware", "baking mold", "cake mold", "baking tray", "baking pan",
       "casserole", "dutch oven", "pressure cooker", "tencere*", "tava", "tavasi", "tavalar",
       "firin kalib*", "kek kalib*", "pasta kalib*", "dokum tencere*", "duduklu tencere*"),
      ("flower pot", "plant pot", "planter", "saksi*", "toy", "oyuncak*")),
    R("ev-yasam/mutfak/mutfak-gerecleri", 88,
      ("kitchen knife", "knife set", "chef knife", "cutting board", "chopping board",
       "peeler", "grater", "spatula", "whisk", "kitchen scissors", "can opener",
       "garlic press", "kitchen utensils", "kitchen utensil", "utensil set", "measuring cup",
       "kitchen scale", "mutfak bicag*", "kesme tahta*", "rende*", "spatula*",
       "sebze dograyici*", "mutfak terazi*", "mutfak makas*", "soyacak*"),
      ("pocket knife", "hunting knife", "folding knife", "tactical", "camping", "toy",
       "oyuncak*", "makeup", "makyaj*")),
    R("ev-yasam/mutfak/saklama", 88,
      ("food storage", "kitchen storage", "storage container", "food container", "lunch box",
       "bento box", "vacuum sealer", "spice jar", "spice rack", "saklama kab*", "yemek kab*",
       "beslenme kutu*", "erzak kab*", "baharatlik*", "vakum makine*"),
      ("dog", "cat", "pet", "kopek*", "kedi*")),
    R("ev-yasam/mutfak/sofra", 85,
      ("dinnerware", "tableware", "dinner plate", "ceramic plate", "serving plate",
       "dessert plate", "salad bowl", "ceramic bowl", "soup bowl", "rice bowl", "noodle bowl",
       "cutlery", "flatware", "drinkware", "coffee mug", "tea cup", "teapot", "tea set",
       "wine glass", "wine glasses", "serving tray", "tabak*", "catal bicak*", "bardak*",
       "fincan*", "caydanlik*", "demlik*", "sofra*", "servis tabag*", "kupa bardak*"),
      ("dog", "cat", "pet", "feeder", "kopek*", "kedi*", "mama*", "toilet", "singing bowl",
       "toy", "oyuncak*", "sofra bezi", "vacuum flask", "thermos")),
    R("ev-yasam/mutfak/termos-matara", 88,
      ("thermos", "vacuum flask", "vacuum flasks", "water bottle", "sports bottle",
       "insulated bottle", "tumbler", "travel mug", "shaker bottle", "termos*", "matara*",
       "su sise*", "suluk*"),
      ("baby bottle", "feeding bottle", "perfume bottle", "spray bottle", "bottle opener",
       "hot water bottle", "biberon*", "pet", "dog", "cat", "kopek*", "kedi*", "bag",
       "holder", "canta*")),
    R("ev-yasam/ev-tekstili", 88,
      ("home textile", "bedding", "bed sheet", "bed linen", "duvet cover", "pillowcase",
       "pillow case", "pillow cover", "cushion cover", "blanket", "throw blanket", "towel",
       "bath towel", "curtain", "curtains", "rug", "carpet", "doormat", "door mat",
       "table cloth", "tablecloth", "sofa cover", "nevresim*", "carsaf*", "yastik kilif*",
       "yorgan*", "battaniye*", "havlu*", "perde*", "hali", "halisi", "halilar", "paspas*",
       "kirlent*", "koltuk ortu*", "masa ortu*", "pike*", "ev tekstil*"),
      ("car", "pet", "dog", "cat", "towel rack", "towel holder", "curtain rod",
       "curtain hook", "shower curtain", "kopek*", "kedi*", "arac*", "araba*", "oto",
       "havluluk*", "baby", "bebek*")),
    R("ev-yasam/mobilya", 88,
      ("furniture", "office chair", "dining chair", "accent chair", "rocking chair",
       "bar stool", "dining table", "coffee table", "coffee tables", "side table",
       "folding table", "computer desk", "office desk", "standing desk", "bedside table",
       "end table", "bookshelf", "wall shelf", "wardrobe", "bed frame", "tv stand",
       "tv cabinet", "shoe rack", "shoe cabinet", "mobilya*", "sandalye*", "kitaplik*",
       "gardirop*", "sehpa*", "tabure*", "komodin*", "calisma masa*", "yemek masa*",
       "tv unite*", "ayakkabilik*"),
      ("toy", "doll", "miniature", "dollhouse", "oyuncak*", "cover", "kilif*", "ortu*",
       "gaming chair", "oyuncu koltu*", "car", "arac*")),
    # Ortam kokusu (karar 0142): aroma difuzoru ev dekorasyonu, parfum degil.
    R("ev-yasam/dekorasyon", 85,
      ("essential oil diffuser", "aroma diffuser", "aromatherapy diffuser", "reed diffuser",
       "oil diffuser", "room fragrance", "home fragrance", "oda koku*"),
      ("car", "bottle", "diffuser bottle", "arac*", "oto", "araba*")),
    R("ev-yasam/dekorasyon", 85,
      ("home decor", "home decoration", "wall sticker", "wall stickers", "wall art",
       "wall decor", "wall clock", "photo frame", "picture frame", "vase",
       "artificial flower", "artificial flowers", "candle", "candle holder",
       "christmas decoration", "wall hanging", "tapestry", "decorative mirror", "wall mirror",
       "ev dekor*", "dekorasyon*", "duvar saat*", "cerceve*", "vazo*", "yapay cicek*",
       "mumluk*", "kokulu mum*", "duvar sticker*", "duvar dekor*", "biblo*"),
      ("car", "makeup", "cosmetic", "makyaj*", "arac*", "nail", "tirnak*", "cake", "pasta*",
       "party", "parti*", "birthday")),
    R("ev-yasam/aydinlatma", 88,
      ("lights lighting", "lighting", "led light", "led strip", "led strips", "led lamp",
       "led bulb", "light bulb", "ceiling light", "chandelier", "pendant light",
       "pendant lamp", "table lamp", "desk lamp", "floor lamp", "wall lamp", "night light",
       "string lights", "fairy lights", "flashlight", "torch", "headlamp", "solar light",
       "garden light", "aydinlatma*", "avize*", "abajur*", "lamba*", "ampul*", "led serit*",
       "gece lamba*", "el feneri*", "kafa lamba*"),
      ("car", "headlight", "tail light", "motorcycle", "bicycle", "bike", "far", "fari",
       "stop lamba*", "arac*", "oto", "araba*", "bisiklet*", "motosiklet*", "nail lamp",
       "uv nail", "nail", "tirnak*", "ring light", "phone", "toy", "oyuncak*", "aquarium",
       "akvaryum*", "lightning", "light blue", "light green", "light pink", "light gray",
       "light grey", "lightweight", "light weight")),
    R("ev-yasam/banyo", 85,
      ("bathroom", "bathroom accessories", "shower head", "shower curtain", "toilet seat",
       "bath mat", "soap dispenser", "toothbrush holder", "towel rack", "towel holder",
       "faucet", "bathroom shelf", "banyo*", "dus baslig*", "klozet*", "sabunluk*",
       "havluluk*", "lavabo bataryas*", "banyo bataryas*", "musluk*", "dus perde*"),
      ("bathroom scale", "dog", "pet", "baby bath", "bebek*", "kopek*")),
    R("ev-yasam/duzenleme-temizlik", 85,
      ("storage box", "storage bag", "storage basket", "drawer organizer",
       "closet organizer", "hanger", "hangers", "clothes hanger", "laundry basket",
       "vacuum storage bag", "household cleaning", "cleaning tools", "cleaning brush",
       "cleaning cloth", "cleaning sponge", "window cleaner", "mop", "broom", "dustpan",
       "trash can", "garbage bag", "duzenleyici*", "organizer", "askilik*", "elbise askisi",
       "camasir sepet*", "temizlik bez*", "temizlik firca*", "temizlik set*", "cop kova*",
       "cop poset*", "sunger*", "saklama kutu*", "hurc*", "vakumlu poset*"),
      ("car", "arac*", "oto", "shoe", "pet", "dog", "cat", "kopek*", "kedi*", "litter",
       "lens", "makeup", "makyaj*", "pool", "aquarium", "food", "kitchen", "cable organizer",
       "earphone", "headphone", "jewelry", "taki*", "cosmetic", "tool", "toy", "oyuncak*")),
    R("ev-yasam/ev-aletleri", 88,
      ("home appliances", "household appliances", "beyaz esya*", "ev aleti", "ev aletleri")),
    R("ev-yasam/ev-aletleri/kucuk-ev-aletleri", 88,
      ("air fryer", "air fryers", "airfryer", "blender", "juicer", "hand mixer",
       "stand mixer", "food processor", "electric kettle", "toaster", "rice cooker",
       "sandwich maker", "waffle maker", "steam iron", "electric iron", "clothes iron",
       "garment steamer", "humidifier", "air purifier", "dehumidifier", "ceiling fan",
       "electric fan", "desk fan", "neck fan", "portable fan", "usb fan", "handheld fan",
       "tower fan", "standing fan", "space heater", "electric heater", "room heater",
       "air cooler", "fritoz*", "blender*", "mikser*", "kettle*", "su isitici*",
       "tost makine*", "utu", "utusu", "buharli utu*", "nemlendirici*", "hava temizleyici*",
       "vantilator*", "isitici*", "ekmek kizartma*", "dograyici*", "meyve sikacag*",
       "mutfak robot*"),
      ("car", "arac*", "oto", "hair", "sac*", "curling", "straightener", "replacement",
       "part", "parts", "filter for", "blade for", "blender bottle", "shaker", "case",
       "kilif*", "toy", "oyuncak*", "laptop", "cpu", "baby", "bebek*", "yedek*", "filtre*")),
    R("ev-yasam/ev-aletleri/supurge", 88,
      ("vacuum cleaner", "vacuum cleaners", "robot vacuum", "cordless vacuum",
       "handheld vacuum", "stick vacuum", "supurge*", "robot supurge*"),
      ("filter", "bag", "brush", "replacement", "part", "parts", "accessories", "accessorie",
       "accessory", "yedek*", "filtre", "filtresi", "filtreleri", "firca", "fircasi", "fircalari",
       "toz torbasi", "toz torbalari", "fan motoru", "tamir seti", "mop pad", "roller")),
    R("ev-yasam/yapi-market", 85, ("yapi market*", "hirdavat yapi market*")),
    R("ev-yasam/yapi-market/el-aletleri", 88,
      ("hand tools", "hand tool", "screwdriver", "screwdriver set", "wrench", "pliers",
       "hammer", "tape measure", "tool set", "tool kit", "toolbox", "tool box", "socket set",
       "spanner", "utility knife", "tornavida*", "pense*", "cekic*", "anahtar takim*",
       "alet canta*", "alet takim*", "alet set*", "metre serit*", "maket bicag*"),
      ("toy", "kids", "oyuncak*", "bike", "bicycle", "bisiklet*", "nail", "manicure",
       "makeup", "makyaj*", "phone repair", "electric screwdriver", "cordless", "drill")),
    R("ev-yasam/yapi-market/elektrikli-aletler", 88,
      ("power tools", "power tool", "cordless drill", "electric drill", "electric drills",
       "impact driver", "impact wrench", "angle grinder", "circular saw", "jigsaw",
       "rotary tool", "heat gun", "electric screwdriver", "hammer drill", "matkap*",
       "sarjli matkap*", "taslama*", "dekupaj*", "darbeli matkap*", "vidalama*",
       "sicak hava tabanca*"),
      ("battery", "batteries", "battery for", "charger", "nail", "dental", "manicure",
       "dentist", "toy", "kids", "puzzle", "oyuncak*", "tirnak*", "batarya*", "sarj aleti",
       "for makita", "for dewalt", "for bosch", "for milwaukee", "replacement", "part",
       "accessories", "accessorie", "accessory", "carbon brush", "armature", "stator",
       "chuck", "blade", "bit")),
    # Alet yedek parca ve aksesuari (karar 0139): aletin kendisi degil.
    R("ev-yasam/yapi-market/alet-yedek-parca", 88,
      ("power tool accessories", "power tool accessory", "tool accessories", "carbon brush",
       "armature", "stator", "drill chuck", "keyless chuck", "lathe chuck", "scroll chuck",
       "drill bit", "drill bits",
       "saw blade", "saw blades", "grinding wheel", "cutting disc", "cutting disk",
       "sanding disc", "sanding pad",
       "polishing pad", "collet", "yedek parca matkap*", "matkap ucu",
       "matkap uclari", "testere bicagi"),
      ("toy", "oyuncak*", "nail", "dental", "manicure", "tirnak*", "hair", "sac*", "pet",
       "dog", "cat", "kopek*", "kedi*", "car", "arac*", "oto", "engine")),
    R("ev-yasam/yapi-market/hirdavat", 85,
      ("screws", "screw set", "bolts", "nuts and bolts", "hex nut", "lock nut", "hinges",
       "hinge", "door handle", "cabinet handle", "drawer pull", "door lock", "padlock",
       "pipe fitting", "duct tape", "sealant", "vida*", "civata*", "somun*", "mentese*",
       "kapi kol*", "asma kilit*", "yapistirici*", "dubel*"),
      ("phone", "laptop", "car", "smart", "nail", "lash", "wig", "eyelash", "tirnak*",
       "kirpik*", "peruk*", "glasses", "toy", "oyuncak*")),
    # --- Moda / Giyim -----------------------------------------------------------------
    R(KADIN, 92,
      ("women s clothing", "womens clothing", "women clothing", "ladies clothing",
       "kadin giyim*", "women s intimates")),
    R(ERKEK, 92, ("men s clothing", "mens clothing", "men clothing", "erkek giyim*")),
    R(_both("ust-giyim"), 88,
      ("t shirt", "t shirts", "tshirt", "tee shirt", "tops tees", "tank top", "crop top",
       "shirt", "shirts", "polo shirt", "hoodie", "hoodies", "sweatshirt", "sweatshirts",
       "sweater", "sweaters", "cardigan", "pullover", "tisort*", "gomlek*", "kazak", "kazagi",
       "kazaklar",
       "hirka*", "sweatshirt*", "atlet", "atleti"),
      KIDS + PETS + ("doll", "shirt collar", "shirt stay", "sportswear", "jersey",
                     "shirt dress", "elbise*", "pajama", "pyjama", "pijama*", "sleepwear",
                     "costume", "kostum*", "compression")),
    R(f"{KADIN}/ust-giyim", 88, ("blouse", "blouses", "bluz*", "tunik*", "tunic")),
    R(_both("alt-giyim"), 88,
      ("pants", "trousers", "jeans", "shorts", "leggings", "joggers", "sweatpants",
       "cargo pants", "pantolon*", "sort", "sortu", "sortlar", "tayt*", "jean",
       "kot pantolon*", "esofman alt*", "swim trunks", "board shorts"),
      KIDS + PETS + ("short sleeve", "short sleeved", "short sleeves", "doll", "pajama",
                     "pyjama", "pijama*", "sleepwear", "yoga", "sport", "sports", "gym",
                     "running", "cycling", "tracksuit", "spor*")),
    R(f"{KADIN}/alt-giyim", 88, ("skirt", "skirts", "etek*", "mini skirt", "midi skirt"),
      ("side skirt", "side skirts", "car", "bumper")),
    R(_both("dis-giyim"), 88,
      ("jacket", "jackets", "coat", "coats", "jackets coats", "parka", "down jacket",
       "windbreaker", "blazer", "trench coat", "puffer", "mont", "montu", "montlar",
       "kaban*", "ceket*", "yagmurluk*", "trenckot*", "yelek*"),
      KIDS + PETS + ("life jacket", "can yelek*", "coat hanger", "coat rack", "car cover",
                     "coat of arms",
                     "doll", "cycling", "motorcycle", "motosiklet*", "reflective",
                     "safety vest")),
    R(f"{KADIN}/elbise", 90,
      ("dress", "dresses", "evening dress", "maxi dress", "midi dress", "party dress",
       "wedding dress", "elbise*", "abiye*", "gelinlik*"),
      KIDS + PETS + ("dress shoes", "dressing", "dresser", "dress shirt", "doll", "costume",
                     "cosplay", "dress up", "kostum*", "askisi", "hanger")),
    R(_both("ic-giyim"), 88,
      ("underwear", "lingerie", "panties", "briefs", "boxer", "boxers", "sleepwear",
       "pajamas", "pajama", "pyjamas", "nightgown", "socks", "intimates", "ic camasir*",
       "kulot*", "boxer*", "pijama*", "corap*", "gecelik*"),
      KIDS + PETS + ("doll", "storage", "organizer", "duzenleyici*")),
    R(f"{KADIN}/ic-giyim", 88, ("bra", "bras", "sutyen*", "bralette", "lingerie set"),
      KIDS + ("sports bra", "spor sutyen*", "bra strap extender")),
    R(f"{KADIN}/mayo-bikini", 88,
      ("swimwear", "swimsuit", "bikini", "bikinis", "one piece swimsuit", "bathing suit",
       "mayo", "mayolar", "mayosu", "bikini*", "haso*"),
      KIDS + PETS + ("doll",)),
    # --- Moda / Ayakkabi --------------------------------------------------------------
    R("moda/ayakkabi", 85, ("shoes", "shoe", "footwear", "ayakkabi*"),
      SHOE_PARTS + KIDS + PETS),
    R("moda/ayakkabi/spor-ayakkabi", 88,
      ("sneakers", "sneaker", "running shoes", "sport shoes", "sports shoes", "trainers",
       "basketball shoes", "tennis shoes", "walking shoes", "spor ayakkabi*",
       "kosu ayakkabi*", "sneaker*"),
      SHOE_PARTS + KIDS + PETS),
    R("moda/ayakkabi/bot", 88,
      ("boots", "ankle boots", "snow boots", "chelsea boots", "combat boots", "booties",
       "cizme*", "bot", "botu", "botlar", "kar botu"),
      SHOE_PARTS + KIDS + PETS + ("boat", "kayak", "sisme*", "kano*", "car boot", "trunk",
                                 "boot cover")),
    R("moda/ayakkabi/sandalet-terlik", 88,
      ("sandals", "sandal", "slippers", "slipper", "flip flops", "flip flop", "terlik*",
       "sandalet*", "parmak arasi*"),
      SHOE_PARTS + KIDS + PETS),
    R("moda/ayakkabi/topuklu", 88,
      ("high heels", "high heel", "stiletto", "platform heels", "topuklu*", "stiletto*"),
      SHOE_PARTS + KIDS + PETS),
    R("moda/ayakkabi/gunluk", 85,
      ("loafers", "loafer", "oxford shoes", "ballet flats", "flat shoes", "casual shoes",
       "canvas shoes", "espadrilles", "babet*", "loafer*", "gunluk ayakkabi*",
       "klasik ayakkabi*"),
      SHOE_PARTS + KIDS + PETS),
    # --- Moda / Canta -----------------------------------------------------------------
    R("moda/canta", 88, ("luggage bags", "women s bags", "men s bags", "canta*", "handbags"),
      ("laptop", "camera", "phone", "storage bag", "vacuum bag", "garbage", "trash",
       "bilgisayar*", "laptop*", "kamera*", "telefon*", "alet canta*", "cop*", "dog", "cat",
       "pet", "kopek*", "kedi*", "sleeping bag", "tea bag", "uyku tulum*", "bebek bakim*",
       "punching bag", "bean bag") + SPEC_SIGNALS),
    R("moda/canta/omuz-cantasi", 90,
      ("shoulder bag", "shoulder bags", "hobo bag", "omuz canta*"),
      ("strap", "laptop", "camera", "yoga", "aski*", "kamera*")),
    R("moda/canta/capraz-canta", 90,
      ("crossbody bag", "crossbody bags", "cross body bag", "messenger bag", "sling bag",
       "capraz canta*", "postaci canta*"),
      ("strap", "aski*", "camera", "kamera*")),
    R("moda/canta/el-cantasi", 88,
      ("handbag", "top handle bag", "top handle bags", "tote bag", "tote", "clutch bag",
       "clutch", "evening bag", "el canta*", "portfoy*", "clutch*"),
      ("clutch kit", "clutch plate", "car", "motorcycle", "brake")),
    R("moda/canta/sirt-cantasi", 88,
      ("backpack", "backpacks", "rucksack", "school bag", "schoolbag", "sirt canta*",
       "okul canta*"),
      ("dog", "pet", "cat", "hiking", "camping", "trekking", "tactical", "hydration",
       "kamp*", "dag*", "trekking*", "kopek*", "kedi*")),
    R("moda/canta/cuzdan", 88,
      ("wallet", "wallets", "purse", "card holder", "card wallet", "coin purse", "cuzdan*",
       "kartlik*"),
      ("phone case", "phone", "case for", "crypto", "hardware wallet", "bitcoin", "telefon*",
       "kilif*", "wallet case", "iphone", "samsung", "galaxy")),
    R("moda/canta/bel-cantasi", 88,
      ("waist bag", "waist pack", "fanny pack", "belt bag", "bum bag", "bel canta*"),
      ("dog", "pet", "running belt phone")),
    R("moda/canta/valiz", 88,
      ("suitcase", "suitcases", "luggage", "carry on", "trolley bag", "trolley case",
       "rolling luggage", "valiz*", "bavul*"),
      ("luggage bags", "luggage tag", "luggage scale", "luggage strap", "luggage lock",
       "cover", "kilif*", "toy", "oyuncak*", "storage box", "puppy", "pet", "kopek*", "evcil*",
       # "Duffle Gym Bag ... Travel Bags Handbags" baslik yigininda "luggage" valiz degildir.
       "duffel", "duffle", "gym bag", "tote")),
    # Spor ve seyahat cantasi (karar 0142): "Luggage & Bags > Travel Bags" kovasi valiz degil;
    # duffel, spor salonu, hafta sonu cantasi.
    R("moda/canta/spor-seyahat-cantasi", 88,
      ("travel bag", "travel bags", "duffel bag", "duffle bag", "duffel", "duffle", "gym bag",
       "sports bag", "sport bag", "fitness bag", "weekender bag", "weekend bag",
       "overnight bag", "holdall", "spor canta*", "seyahat canta*"),
      ("toy", "oyuncak*", "pet", "puppy", "kopek*", "evcil*", "cosmetic", "makeup",
       "toiletry", "wash bag", "laptop sleeve", "storage bag", "vacuum")),
    # --- Moda / Aksesuar --------------------------------------------------------------
    R("moda/aksesuar", 88,
      ("apparel accessories", "fashion accessories", "moda aksesuar*", "giyim aksesuar*")),
    R("moda/aksesuar/taki", 85,
      ("jewelry accessories", "jewelry", "jewellery", "necklace", "necklaces", "earrings",
       "earring", "bracelet", "bracelets", "wedding ring", "engagement ring", "finger ring",
       "silver ring", "gold ring", "promise ring", "ring for women", "rings for women",
       "ring for men", "rings for men", "pendant necklace", "anklet", "brooch",
       "body jewelry", "jewelry sets", "kolye*", "kupe*", "bileklik", "bileklikler",
       "yuzuk*", "halhal*", "bros", "taki", "takilar", "takisi", "gerdanlik*", "piercing*"),
      ("smart bracelet", "fitness", "watch", "key ring", "ring light", "phone ring",
       "pendant light", "pendant lamp", "jewelry box", "jewelry organizer", "jewelry making",
       "jewelry storage", "akilli*", "dog", "pet", "teething", "making", "beads for",
       "saat*", "kutu*", "duzenleyici*")),
    R("moda/aksesuar/saat", 88,
      ("watches", "wristwatch", "wrist watch", "quartz watch", "quartz watches",
       "mechanical watch", "automatic watch", "men s watch", "women s watch", "mens watch",
       "womens watch", "kol saat*", "erkek saat*", "kadin saat*"),
      ("smart", "smartwatch", "band", "strap", "wall clock", "duvar*", "akilli*", "kordon*",
       "alarm clock", "watch box", "watch winder", "watch repair", "watch battery",
       "screen protector", "case", "charger", "kids", "kayis*")),
    R("moda/aksesuar/gunes-gozlugu", 88,
      ("sunglasses", "sun glasses", "polarized sunglasses", "eyeglasses", "glasses frame",
       "eyeglass frame", "reading glasses", "gunes gozlug*", "gozluk*", "optik cerceve*"),
      ("vr glasses", "3d glasses", "safety glasses", "goggles", "glasses case",
       "glasses chain", "glasses cleaner", "wine glasses", "smart glasses", "gozluk kilif*",
       "gozluk ip*", "koruyucu gozluk*", "kayak gozlug*", "yuzucu gozlug*", "dog", "pet",
       "toy")),
    R("moda/aksesuar/sapka-bere", 85,
      ("hat", "hats", "baseball cap", "trucker cap", "sun cap", "knitted cap", "beanie",
       "bucket hat", "bucket hats", "beret", "sun hat", "sapka*", "bere", "bereler",
       "beresi", "kasket*"),
      ("hard hat", "hat box", "hat rack", "hat stand", "dog", "pet", "cat", "kopek*",
       "kedi*", "doll", "party hat", "christmas hat", "toy", "helmet", "kask*")),
    R("moda/aksesuar/kemer", 85,
      ("belt", "belts", "leather belt", "waist belt", "kemer*"),
      ("seat belt", "timing belt", "conveyor", "belt sander", "drive belt", "belt clip",
       "belt bag", "emniyet kemer*", "triger*", "bel canta*", "massage belt",
       "slimming belt", "waist trainer", "sauna", "car", "dog", "pet", "tool belt",
       "weight lifting", "kopek*", "arac*", "oto", "zayiflama*")),
    R("moda/aksesuar/sac-aksesuari", 85,
      ("hair accessories", "hair clip", "hair clips", "hair claw", "scrunchie", "scrunchies",
       "headband", "hair band", "hairpin", "hair tie", "toka", "tokasi", "tokalar",
       "sac bandi", "sac aksesuar*"),
      ("hair dryer", "hair straightener", "wig", "hair extension", "clipper", "earphone",
       "headphone", "kulaklik*", "sport headband", "sweatband")),
    R("moda/aksesuar/atki-sal", 85,
      ("scarf", "scarves", "shawl", "hijab", "neck warmer", "atki*", "sal", "sali",
       "sallar", "esarp*", "pashmina"),
      PETS),
    # --- Saglik / Kozmetik ------------------------------------------------------------
    R("saglik-kozmetik", 85,
      ("beauty health", "beauty and health", "kozmetik kisisel bakim*",
       "kisisel bakim kozmetik")),
    R("saglik-kozmetik/kozmetik", 88, ("cosmetics", "kozmetik")),
    R("saglik-kozmetik/kozmetik/makyaj", 90,
      ("makeup", "make up", "lipstick", "lip gloss", "mascara", "eyeliner", "eyeshadow",
       "eye shadow", "concealer", "blush", "highlighter", "makeup brush", "makeup brushes",
       "makeup sponge", "false eyelashes", "eyelashes", "eyebrow pencil", "foundation",
       "makyaj*", "ruj", "rujlar", "ruju", "maskara*", "rimel*", "far paleti", "fondoten*",
       "kapatici*", "allik*", "kirpik*", "kas kalem*", "goz kalem*", "dudak parlatici*"),
      ("makeup bag", "makeup organizer", "makeup mirror", "makeup remover", "makeup box",
       "highlighter pen", "marker", "doll", "toy", "kids makeup", "oyuncak*",
       "makyaj canta*", "makyaj ayna*", "makyaj temizle*", "makyaj duzenleyici*",
       "foundation repair", "costume")),
    R("saglik-kozmetik/kozmetik/cilt-bakimi", 90,
      ("skin care", "skincare", "face cream", "moisturizer", "face serum", "facial serum",
       "serum", "sheet mask", "facial mask", "clay mask", "sunscreen", "sunblock", "toner",
       "cleanser", "face wash", "eye cream", "acne", "body lotion", "body cream",
       "cilt bakim*", "yuz krem*", "nemlendirici krem*", "yuz nemlendirici*", "serum*",
       "yuz maske*", "kil maske*", "gunes krem*", "tonik*", "yuz yikama*", "goz krem*",
       "vucut losyon*", "akne*", "sivilce*", "makyaj temizle*", "makeup remover"),
      ("hair serum", "hair mask", "sac*", "disposable", "medical", "surgical", "kn95", "n95",
       "protective mask", "dust mask", "hava nemlendirici*", "dog", "pet", "car", "leather",
       "deri bakim*", "shoe", "ayakkabi*", "screen", "ekran*")),
    R("saglik-kozmetik/kozmetik/sac-bakimi", 88,
      ("hair care", "shampoo", "conditioner", "hair mask", "hair oil", "hair serum",
       "hair dye", "hair color", "hair growth", "dry shampoo", "hair spray", "hair wax",
       "sampuan*", "sac bakim*", "sac krem*", "sac maske*", "sac boya*", "sac yag*",
       "sac spreyi", "sac serum*"),
      ("dog", "pet", "cat", "kopek*", "kedi*", "wig", "hair extension", "peruk*", "carpet",
       "car shampoo", "oto sampuan*", "air conditioner", "air conditioning")),
    R("saglik-kozmetik/kozmetik/parfum", 90,
      ("perfume", "perfumes", "fragrance", "eau de parfum", "eau de toilette", "cologne",
       "body mist", "deodorant", "parfum*", "deodorant*", "kolonya*", "edp", "edt"),
      ("car perfume", "car air freshener", "car fragrance", "diffuser", "oda koku*",
       "arac koku*", "oto koku*", "araba koku*", "fragrance oil", "candle", "mum*",
       "perfume bottle", "empty bottle", "laundry", "camasir*",
       # Urun turu ismi koku sifatini ezer: "Shower Gel ... Fragrance" dus jelidir (karar 0141).
       "shower gel", "body wash", "shower milk", "bath milk", "soap", "lotion", "shampoo",
       "conditioner", "detergent", "softener", "hand wash", "body scrub", "sabun*",
       "dus jeli*", "sampuan*", "losyon*",
       # Ambalaj ve parca parfum degildir: sise, damlalik, atomizer, pompa basligi.
       "dropper", "pipette", "atomizer", "spray top", "pump top", "spray pump", "refillable",
       "sub bottle", "bottle cap", "perspiration pad", "sweat pad", "underarm pad",
       # Karar 0142: bos kap/roll-on sisesi, ortam kokusu ve kullanim amaci parfum degildir.
       "empty", "container", "roller bottle", "roll on bottle", "glass bottle", "urinal",
       "deodorizer", "air freshener", "toilet", "aromatherapy diffuser",
       # Kaynak adi: karisik kova asagidaki zayif kuralla eslenir.
       "fragrance deodorant")),
    # "Beauty & Health > Fragrances & Deodorants" saticinin karisik kovasi (karar 0142): bos
    # sise, roll-on kabi, difuzor, pisuar koku gidericisi. Zayif kaynak: baslik parfumu
    # dogrulamadikca yazilmaz.
    R("saglik-kozmetik/kozmetik/parfum", 75, ("fragrance deodorant",), source_only=True),
    R("saglik-kozmetik/kozmetik/tirnak", 90,
      ("nail polish", "gel polish", "nail gel", "nail art", "nail tips", "press on nails",
       "nail lamp", "nail drill", "manicure", "pedicure", "nail file", "nail clipper",
       "fake nails", "oje*", "kalici oje*", "protez tirnak*", "tirnak*", "manikur*",
       "pedikur*"),
      ("dog", "pet", "cat", "kopek*", "kedi*", "nail gun", "nails and screws")),
    R("saglik-kozmetik/kisisel-bakim", 88,
      ("personal care", "hair dryer", "hair straightener", "flat iron", "curling iron",
       "hair curler", "hot air brush", "massager", "massage gun", "kisisel bakim*",
       "sac kurutma*", "sac duzlestirici*", "sac masa*", "masaj alet*", "masaj tabanca*",
       # Hijyen/cihaz urunleri (karar 0141): koku ya da sac bakimi kovasina konsa da urun turu.
       "perspiration pad", "sweat pad", "underarm pad", "armpit pad", "straightening comb",
       "hair straightening comb", "electric hair comb", "hot comb"),
      ("car", "dog", "pet", "stand", "holder", "case", "kilif*", "stand*", "replacement",
       "part")),
    R("saglik-kozmetik/kisisel-bakim/tiras-epilasyon", 90,
      ("shaver", "electric shaver", "electric shavers", "razor", "hair clipper",
       "hair trimmer", "beard trimmer", "nose trimmer", "epilator", "hair removal", "ipl",
       "waxing", "tiras*", "sakal*", "epilasyon*", "epilator*", "agda*", "jilet*",
       "sac kesme makine*"),
      ("grass trimmer", "hedge trimmer", "string trimmer", "garden", "lawn", "cim bicme*",
       "cit kesme*", "dog", "pet", "cat", "pet clipper", "nail clipper", "kopek*", "kedi*",
       "replacement head", "blade", "case", "kilif*", "yedek*", "lint", "fabric shaver",
       "tuy topu*")),
    R("saglik-kozmetik/kisisel-bakim/agiz-dis", 90,
      ("toothbrush", "electric toothbrush", "toothpaste", "teeth whitening", "water flosser",
       "oral irrigator", "dental floss", "dis firca*", "dis macun*", "dis beyazlat*",
       "agiz dus*", "agiz bakim*", "dis ipi"),
      ("toothbrush holder", "dog", "pet", "cat", "kopek*", "kedi*", "replacement head",
       "brush heads", "yedek*", "case", "kilif*")),
    R("saglik-kozmetik/peruk", 90,
      ("hair extensions wigs", "wig", "wigs", "lace front wig", "hair extensions",
       "hair extension", "hairpiece", "toupee", "hair bundles", "peruk*", "sac kaynak*",
       "postis*"),
      ("doll", "dog", "pet", "toy")),
    R("saglik-kozmetik/saglik", 88,
      ("health care", "healthcare", "medical supplies", "blood pressure monitor",
       "pulse oximeter", "hearing aid", "knee brace", "posture corrector", "first aid",
       "medical thermometer", "body thermometer", "tansiyon alet*", "ates olcer*",
       "medikal*", "dizlik*", "bel korse*", "isitme cihaz*", "ilk yardim*", "vitamin",
       "supplement", "takviye*"),
      ("meat thermometer", "cooking thermometer", "kitchen thermometer", "aquarium", "dog",
       "pet", "cat", "kopek*", "kedi*", "serum*", "krem*", "vitamin c serum", "toy")),
    R("saglik-kozmetik/cinsel-saglik", 92,
      ("sex toy", "sex toys", "vibrator", "dildo", "adult toys", "adult toy", "lubricant",
       "condom", "condoms", "erotic", "cinsel*", "prezervatif*", "kayganlastirici*",
       "vibrator*")),
    # --- Anne / Bebek -----------------------------------------------------------------
    R("anne-bebek", 88, ("mother kids", "mother baby", "anne bebek*", "bebek urun*")),
    R("anne-bebek/bebek-arabasi", 85, ("strollers accessories", "strollers"), source_only=True),
    R("anne-bebek/oyuncak", 85,
      ("toys hobbies", "toy", "toys", "kids toy", "toys for kids", "oyuncak*"),
      ("sex", "adult", "dog", "cat", "pet", "parrot", "bird", "kopek*", "kedi*", "cinsel*",
       "toy box", "toy storage", "toy organizer", "duzenleyici*")),
    R("anne-bebek/oyuncak/egitici", 88,
      ("educational toys", "educational toy", "montessori", "stem toys", "jigsaw puzzle",
       "puzzle", "puzzles", "building blocks", "building block", "egitici oyuncak*",
       "yapboz*", "puzzle*", "montessori*", "lego*"),
      ("dog", "cat", "pet", "kopek*", "kedi*", "puzzle box", "puzzle mat")),
    R("anne-bebek/oyuncak/figur-model", 85,
      ("action figure", "action figures", "anime figure", "figure model", "model kit",
       "diecast", "die cast", "aksiyon figur*", "figur oyuncak*", "koleksiyon figur*"),
      ("dog", "pet")),
    R("anne-bebek/oyuncak/uzaktan-kumandali", 88,
      ("rc car", "rc cars", "remote control car", "rc truck", "rc helicopter", "rc plane",
       "rc boat", "remote control toy", "remote control toys", "uzaktan kumandali*"),
      ("tv remote", "battery", "part", "parts", "replacement", "tv", "air conditioner",
       "klima*", "televizyon*")),
    R("anne-bebek/oyuncak/pelus", 88,
      ("plush toy", "plush toys", "stuffed animal", "stuffed animals", "stuffed toy",
       "teddy bear", "pelus*"),
      ("dog", "pet", "cat", "slipper", "slippers", "kopek*", "kedi*", "terlik*", "pillow")),
    R("anne-bebek/bebek-bakim", 90,
      ("baby care", "baby bottle", "feeding bottle", "pacifier", "pacifiers", "diaper",
       "diapers", "baby carrier", "baby bath", "teether", "high chair", "highchair",
       "feeding chair",
       "breast pump", "baby monitor", "biberon*", "emzik*", "bebek bezi",
       "mama sandalye*", "bebek bakim*", "gogus pompa*", "bebek kamera*"),
      ("doll", "dog", "pet", "cat", "kopek*", "kedi*", "toy", "oyuncak*", "stroller", "pram",
       "pushchair", "puset*", "bebek araba*")),
    # Bebek arabasi ve aksesuari (karar 0139): aksesuar kurali daha ozel dal oldugundan ikisi
    # birlikte eslesirse aksesuar kazanir.
    R("anne-bebek/bebek-arabasi", 90,
      ("stroller", "strollers", "baby stroller", "pushchair", "pram", "baby carriage",
       "bebek arabasi*", "puset*"),
      ("toy stroller", "doll stroller", "doll pram", "oyuncak*", "toy", "doll", "dog stroller",
       "pet stroller", "dog", "pet", "cat", "kopek*", "kedi*")),
    R("anne-bebek/bebek-arabasi/aksesuar", 90,
      ("stroller accessories", "stroller accessory", "stroller organizer", "stroller hook",
       "stroller rain cover", "stroller cup holder", "stroller fan", "stroller liner",
       "stroller mosquito net", "stroller footmuff", "stroller bag", "stroller cover",
       "stroller clip", "stroller wheel", "stroller seat pad", "stroller sunshade",
       "stroller blanket", "stroller mat", "pram accessories", "pram organizer",
       "pram rain cover", "pram liner", "pushchair accessories", "bebek arabasi aksesuar*",
       "bebek arabasi organizer*", "puset aksesuar*", "puset organizer*", "puset yagmurluk*"),
      ("toy", "doll", "oyuncak*", "dog", "pet", "cat", "kopek*", "kedi*")),
    R("anne-bebek/cocuk-giyim", 88,
      ("children s clothing", "kids clothing", "kids clothes", "children clothing",
       "baby clothing", "baby clothes", "girls dress", "girl dress", "girls clothing",
       "boys clothing", "kids dress", "kids t shirt", "boys t shirt", "girls t shirt",
       "kids pajamas", "kids jacket", "kids hoodie", "toddler clothing", "baby romper",
       "romper", "kids shoes", "children s shoes", "baby shoes", "boys shoes", "girls shoes",
       "kids sneakers", "boys sneakers", "girls sneakers", "toddler shoes",
       "toddler sneakers", "cocuk giyim*", "bebek giyim*", "cocuk elbise*", "kiz cocuk*",
       "erkek cocuk*", "cocuk ayakkabi*", "bebek ayakkabi*", "bebek tulum*", "zibin*"),
      ("toy", "doll", "oyuncak*", "dog", "pet", "kopek*")),
    # --- Kitap / Muzik / Hobi ---------------------------------------------------------
    R("kitap-muzik-hobi", 85, ("kitap muzik*", "hobi oyuncak*")),
    R("kitap-muzik-hobi/kitap", 85,
      ("book", "books", "novel", "kitap", "kitabi", "kitaplar", "roman", "romani",
       "romanlar"),
      ("notebook", "book cover", "book stand", "bookmark", "book light", "book case",
       "kitaplik*", "kitap ayrac*", "kitap kilif*", "phone", "case")),
    R("kitap-muzik-hobi/hobi-sanat", 85,
      ("arts crafts", "art supplies", "acrylic paint", "watercolor", "diamond painting",
       "paint by numbers", "sketchbook", "calligraphy", "scrapbook", "scrapbooking",
       "diy craft", "resin art", "epoxy resin", "jewelry making", "hobi*", "boyama*",
       "tuval*", "resim malzeme*", "akrilik boya*", "sulu boya*", "elmas mozaik*",
       "kendin yap*"),
      ("nail art", "car paint", "wall paint", "face paint", "body paint", "makeup",
       "makyaj*", "tirnak*")),
    R("kitap-muzik-hobi/dikis-orgu", 88,
      ("sewing", "sewing machine", "knitting", "crochet", "yarn", "embroidery",
       "cross stitch", "dikis makine*", "dikis set*", "dikis malzeme*", "orgu ip*",
       "orgu sis*", "ip yumak*", "nakis*", "kanavice*", "tig isi*"),
      ("dog", "pet", "toy")),
    R("kitap-muzik-hobi/muzik-aletleri", 88,
      ("musical instruments", "musical instrument", "guitar", "electric guitar",
       "acoustic guitar", "ukulele", "digital piano", "piano", "violin", "drum kit",
       "drum set", "harmonica", "kalimba", "flute", "saxophone", "guitar strings", "capo",
       "guitar pick", "guitar pedal", "gitar*", "ukulele*", "piyano*", "keman*", "bateri*",
       "baglama*", "mizika*", "kalimba*", "flut*"),
      ("champagne", "toy", "oyuncak*", "kids", "piano lamp", "guitar shaped", "brake",
       "washing")),
    R("kitap-muzik-hobi/kirtasiye-ofis", 88,
      ("office school supplies", "office supplies", "school supplies", "writing supplies",
       "stationery", "notebook", "notebooks", "pen", "pens", "gel pens", "pencil", "pencils",
       "marker", "markers", "highlighter pen", "stapler", "sticky notes", "planner",
       "journal", "pencil case", "eraser", "ruler", "calculator", "label maker",
       "kirtasiye*", "defter*", "kalem", "kalemi", "kalemler", "ajanda*", "silgi*",
       "cetvel*", "zimba*", "hesap makine*", "post it", "kalemlik*", "not defter*"),
      ("notebook computer", "notebook pc", "laptop", "notebook stand", "notebook bag",
       "notebook cooler", "stylus", "touch pen", "pen for ipad", "apple pencil",
       "eyebrow pencil", "eyeliner", "lip pencil", "kas kalem*", "goz kalem*",
       "dudak kalem*", "vape", "insulin", "pen drive", "pen tester", "voltage pen",
       "tattoo", "nail art", "kalem pil*", "dokunmatik kalem*", "ekran kalem*", "makyaj*",
       "3d pen") + SPEC_SIGNALS),
    R("kitap-muzik-hobi/parti", 85,
      ("weddings events", "event party", "party supplies", "party decoration", "balloons",
       "balloon", "birthday decoration", "birthday party", "wedding decoration", "confetti",
       "cake topper", "party favor", "halloween", "costume", "costumes", "cosplay",
       "parti malzeme*", "balon*", "dogum gunu*", "kostum*", "konfeti*"),
      ("balloon sleeve", "balon kol*", "hot air balloon", "wig", "peruk*", "lingerie",
       "dog", "pet", "kopek*")),
    # --- Spor / Outdoor ---------------------------------------------------------------
    R("spor-outdoor", 85, ("sports entertainment", "spor outdoor*")),
    R("spor-outdoor/fitness", 88,
      ("fitness", "fitness equipment", "fitness body building", "gym", "dumbbell",
       "dumbbells", "kettlebell", "resistance band", "resistance bands", "yoga mat",
       "yoga mats", "pilates", "jump rope", "skipping rope", "push up", "pull up bar",
       "ab roller", "exercise bike", "stationary bike", "spin bike", "bodybuilding",
       "fitness*", "dambil*", "pilates*", "direnc band*", "atlama ip*", "egzersiz*",
       "kondisyon*", "yoga minder*"),
      ("pants", "leggings", "shorts", "bra", "top", "shirt", "clothing", "wear", "tayt*",
       "tisort*", "esofman*", "sutyen*", "smart", "watch", "tracker", "bileklik*",
       "akilli*", "dog", "pet")),
    R("spor-outdoor/kamp-outdoor", 88,
      ("camping", "hiking", "camping hiking", "tent", "tents", "sleeping bag",
       "camping chair", "camping stove", "hiking backpack", "camping backpack",
       "trekking pole", "outdoor sports", "outdoor camping", "outdoor hiking", "climbing",
       "hunting", "survival", "binoculars", "kamp", "kamp malzeme*", "kamp sandalye*",
       "kamp ocag*", "cadir*", "uyku tulum*", "trekking*", "avcilik*", "tirmanis*",
       "durbun*"),
      ("play tent", "kids tent", "pet", "dog", "cat", "kopek*", "kedi*", "toy", "oyuncak*")),
    R("spor-outdoor/bisiklet", 88,
      ("bicycle", "bike", "cycling", "mtb", "mountain bike", "road bike", "bike light",
       "bicycle light", "bicycle lights", "bike helmet", "cycling jersey", "bike pedal",
       "electric scooter", "kick scooter", "bisiklet*", "scooter", "scooteri",
       "elektrikli scooter*"),
      ("exercise bike", "stationary bike", "spin bike", "motorbike", "motorcycle",
       "dirt bike", "motor scooter", "motosiklet*", "toy", "oyuncak*")),
    R("spor-outdoor/balikcilik", 88,
      ("fishing", "fishing rod", "fishing reel", "fishing lure", "fishing lures",
       "fishing line", "fishing hook", "fishing tackle", "carp fishing", "balikcilik*",
       "olta*", "misina*", "kamis*", "balik oltasi"),
      ("fish tank", "aquarium", "akvaryum*", "toy", "game")),
    R("spor-outdoor/spor-giyim", 88,
      ("sportswear", "sports wear", "activewear", "gym wear", "yoga pants", "yoga leggings",
       "sports bra", "running shorts", "tracksuit", "football jersey", "soccer jersey",
       "basketball jersey", "compression shirt", "sports t shirt", "spor giyim*",
       "esofman*", "spor tayt*", "spor sutyen*", "forma", "formasi"),
      KIDS + PETS + ("cycling", "bike", "bisiklet*")),
    R("spor-outdoor/su-sporlari", 88,
      ("swimming", "swimming goggles", "swim goggles", "swim cap", "diving", "snorkel",
       "snorkeling", "surf", "surfing", "surfboard", "paddle board", "sup board",
       "life jacket", "wetsuit", "yuzme*", "dalis*", "snorkel*", "kano*", "can yelek*",
       "sorf*"),
      ("swimwear", "swimsuit", "bikini", "mayo*", "bikini*", "dog", "pet", "pool cleaning",
       "toy", "oyuncak*", "kids", "baby")),
    # --- Oto / Bahce ------------------------------------------------------------------
    R("oto-bahce", 85,
      ("automobiles motorcycles", "automobiles parts accessories", "automobiles parts",
       "oto bahce*")),
    R("oto-bahce/oto-aksesuar", 90,
      ("car accessories", "car interior accessories", "car seat cover", "car seat covers",
       "steering wheel cover", "car mat", "car floor mat", "car organizer",
       "car air freshener", "car perfume", "car fragrance", "car sticker", "car decal",
       "car wash", "car cleaning", "car cover", "car sunshade", "car sun shade",
       "oto aksesuar*", "arac aksesuar*", "araba aksesuar*", "oto koltuk kilif*",
       "direksiyon kilif*", "oto paspas*", "arac paspas*", "oto koku*", "arac koku*",
       "araba koku*", "oto yikama*", "oto bakim*"),
      ("toy", "oyuncak*", "phone holder", "phone mount", "telefon tutucu*")),
    R("oto-bahce/oto-elektronik", 90,
      ("car electronics", "dash cam", "dash camera", "dash cameras", "dashcam", "car dvr",
       "car radio", "car stereo", "car mp5", "car mp3", "carplay", "android auto",
       "car speaker", "car speakers", "car amplifier", "gps navigator", "car gps", "obd2",
       "obd", "tire inflator", "car jump starter", "jump starter", "backup camera",
       "reversing camera", "rear view camera", "parking sensor", "head unit",
       "car multimedia", "oto teyp*", "arac kamera*", "geri gorus kamera*", "park sensor*",
       "oto multimedya*", "arac ici kamera*", "oto elektronik*"),
      ("toy", "oyuncak*", "case", "kilif*")),
    R("oto-bahce/oto-yedek-parca", 88,
      ("auto parts", "car parts", "spare parts", "brake pads", "brake pad", "spark plug",
       "oil filter", "air filter for car", "headlight", "headlights", "tail light",
       "taillight", "fog light", "led headlight", "h4 led", "h7 led", "wiper",
       "wiper blade", "shock absorber", "radiator", "alternator", "yedek parca*",
       "fren balata*", "buji*", "yag filtre*", "far ampul*", "silecek*", "amortisor*",
       "oto ampul*", "xenon*"),
      ("phone", "bike", "bicycle", "bisiklet*", "motorcycle", "motosiklet*", "toy",
       "oyuncak*", "model", "printer", "laptop", "vacuum", "supurge*")),
    R("oto-bahce/motosiklet", 90,
      ("motorcycle", "motorbike", "motorcycle accessories", "motorcycle helmet",
       "motocross", "motosiklet*", "motor kask*"),
      ("toy", "oyuncak*", "model", "diecast", "rc", "kids", "lego",
       "automobiles motorcycles")),
    R("oto-bahce/bahce", 88,
      ("garden supplies", "gardening", "garden tools", "lawn mower", "grass trimmer",
       "hedge trimmer", "garden hose", "watering can", "watering", "irrigation",
       "sprinkler", "plant pot", "flower pot", "planter", "plant seeds", "artificial grass",
       "bahce*", "sulama*", "saksi*", "tohum*", "cim bicme*", "cit kesme*", "hortum*",
       "budama*"),
      ("light", "lamp", "aydinlatma*", "lamba*", "toy", "oyuncak*", "gnome",
       "artificial flower", "yapay cicek*", "shower", "dus*", "vacuum", "supurge*")),
    # --- Petshop ----------------------------------------------------------------------
    R("petshop", 88,
      ("pet products", "pet supplies", "pet bed", "pet bowl", "pet feeder", "pet carrier",
       "pet bag", "pet sling", "pet backpack", "pet travel bag", "puppy bag", "pet shoulder bag",
       "puppy sling",
       "pet toy", "pet toys", "pet clothes", "pet grooming", "pet collar", "pet leash",
       "pet hair", "evcil hayvan*", "petshop", "pet shop")),
    R("petshop/kedi", 88,
      ("cat toy", "cat toys", "cat litter", "cat tree", "cat scratcher", "cat scratching",
       "cat bed", "cat food", "cat collar", "cat carrier", "cat bowl", "cat feeder",
       "cat harness", "cat supplies", "kitten", "kedi mama*", "kedi kum*",
       "kedi tirmalama*", "kedi yatag*", "kedi oyuncag*", "kedi tasma*", "kedi tasima*",
       "kedi kab*", "kedi tuvalet*"),
      ("cat eye", "cat ear", "cat ears", "kedi goz*", "kedi kulak*")),
    R("petshop/kopek", 88,
      ("dog toy", "dog toys", "dog collar", "dog collars", "dog leash", "dog harness",
       "dog bed", "dog food", "dog bowl", "dog clothes", "dog clothing", "dog coat",
       "dog jacket", "dog sweater", "dog shoes", "dog carrier", "dog crate", "dog kennel",
       "dog supplies", "kopek mama*", "kopek tasma*", "kopek yatag*", "kopek oyuncag*",
       "kopek kiyafet*", "kopek kab*")),
    R("petshop/akvaryum", 90,
      ("aquarium", "fish tank", "aquarium filter", "aquarium pump", "akvaryum*")),
    # --- Tekne ve deniz (karar 0141) ---------------------------------------------------
    # "Motorcycle Equipments & Parts > Boats" gibi kovalar motosiklet dalina dusuyordu: dal yoktu.
    R("oto-bahce/tekne-deniz", 90,
      ("boat", "boating", "outboard", "outboard motor", "outboard engine", "yacht", "jet ski",
       "jetski", "personal watercraft", "trolling motor", "marine stereo", "marine radio",
       "marine hardware", "marine engine", "marine grade", "marine battery", "marine speaker",
       "marine light", "tekne*", "deniz arac*"),
      ("boat neck", "boat shoe", "boat sock", "boat tote", "tote", "toy", "rc", "rc boat",
       "model", "oyuncak*", "dress", "sweater", "shirt", "sandal", "slipper", "bag", "shoe",
       "kids", "diecast", "gemi maket*")),
    # --- Banyo ve vucut bakimi (karar 0141): "Shower Gel ... Fragrance" parfum degildir -------
    R("saglik-kozmetik/kisisel-bakim/banyo-vucut", 88,
      ("shower gel", "body wash", "shower milk", "bath milk", "bath bomb", "bath salt",
       "bubble bath", "body scrub", "bath scrub", "bath brush", "shower brush", "body brush",
       "back scrubber", "loofah", "exfoliating glove", "bath glove", "scrub glove",
       "bath sponge", "shower sponge", "body sponge", "exfoliating towel", "exfoliating scrub",
       "scrub towel", "bar soap", "hand soap", "bath shower", "banyo urun*", "dus jeli*",
       "vucut yikama*", "sabun*"),
      ("dog", "pet", "cat", "kopek*", "kedi*", "baby", "kids", "bebek*", "mold", "mould",
       "making", "dispenser", "dish", "holder", "box", "curtain", "mat", "bathtub",
       "cleaning", "car", "laundry", "kitchen", "detergent", "camasir*", "sabunluk*")),
    # --- Masa ve kart oyunlari (karar 0141): oyun mati fare altligi degildir ------------------
    R("kitap-muzik-hobi/masa-kart-oyunlari", 90,
      ("playmat", "play mat", "tcg", "ccg", "trading card", "card game", "board game",
       "tabletop game", "playing cards", "poker cards", "card sleeve", "deck box",
       "kutu oyun*", "kart oyun*", "masa oyun*", "iskambil*"),
      ("baby", "infant", "toddler", "crawling", "bebek*", "yoga", "pet", "dog", "cat", "kopek*",
       "kedi*", "gym", "exercise", "fitness", "car", "toy", "wallpaper")),
    # Ambalaj alan isareti (yalniz celiski olcer): sise/damlalik/atomizer "parfum" ya da "ozel
    # bakim" degildir, ambalajdir; kaynak kozmetik dalina koyduysa baslik bunu desteklemelidir.
    R("ev-yasam", 80,
      ("dropper", "pipette", "atomizer", "refillable", "sub bottle", "empty bottle", "spray top",
       "pump top", "bottle cap", "diffuser bottle"), cue=True),
    # --- Guc ve batarya (karar 0139) ---------------------------------------------------
    R("elektronik/guc-batarya/batarya", 90,
      ("lithium battery", "lithium ion battery", "li ion battery", "lifepo4 battery",
       "lifepo4", "18650 battery", "21700 battery", "battery pack", "rechargeable battery",
       "lead acid battery", "button cell", "coin cell", "cr2032", "aa battery", "aaa battery",
       "lipo battery", "akumulator*", "pil paketi", "sarj edilebilir pil*"),
      ("operated", "powered", "case", "holder", "box", "cover", "charger", "charging",
       "tester", "spot welder", "spot welding", "welding", "adapter", "adaptor", "converter",
       "toy", "oyuncak*", "sarj cihaz*", "sarj aleti", "kilif*")),
    R("elektronik/guc-batarya/sarj-cihazi", 90,
      ("battery charger", "lithium battery charger", "18650 charger", "lead acid charger",
       "car battery charger", "smart battery charger", "aa aaa charger", "batarya sarj*",
       "pil sarj*", "aku sarj*"),
      ("phone", "iphone", "usb c cable", "laptop", "case", "holder", "kilif*")),
    R("elektronik/guc-batarya/adaptor-guc-kaynagi", 88,
      ("power supply", "switching power supply", "power adapter", "power adaptor", "ac dc adapter",
       "ac adapter", "dc adapter", "dc power adapter", "led driver", "led power supply",
       "transformer", "voltage converter", "voltage regulator", "solar inverter", "power inverter",
       "ups battery", "uninterruptible", "guc kaynagi*", "adaptor*", "trafo*"),
      ("power supply cable", "cable", "cord", "case", "box", "holder", "stand", "mount",
       "bracket", "plug adapter", "travel adapter", "socket adapter", "phone", "laptop",
       "bluetooth adapter", "wifi adapter", "usb adapter", "audio adapter", "hdmi adapter",
       "otg adapter", "game", "toy", "oyuncak*", "kilif*", "kablo*")),
    # --- Elektrik tesisati, olcum, endustriyel (karar 0139) ---------------------------
    R("ev-yasam/yapi-market/elektrik-tesisati", 88,
      ("circuit breaker", "contactor", "din rail",
       "terminal block", "junction box", "distribution box", "power strip", "extension cord",
       "extension socket", "wall socket", "wall switch", "light switch", "socket outlet",
       "power socket", "wire connector", "cable gland", "fuse holder", "surge protector",
       "voltage protector", "electrical enclosure", "enclosure box", "electrical cable",
       "otomatik sigorta*", "kontaktor*", "klemens*", "priz*", "anahtar kutu*", "sigorta*"),
      ("smart", "wifi", "zigbee", "bluetooth", "car", "arac*", "oto", "usb", "toy", "oyuncak*",
       "audio", "xlr", "mic", "microphone", "speaker", "hdmi", "rj45", "ethernet",
       "fuse puller", "relay module", "solid state relay", "phone", "laptop", "bike",
       "motorcycle", "led strip", "game", "makeup", "kilif*")),
    R("ev-yasam/yapi-market/olcum-aletleri", 88,
      ("multimeter", "oscilloscope", "caliper", "calipers",
       "micrometer", "infrared thermometer", "laser distance meter", "laser rangefinder",
       "rangefinder", "pressure gauge", "thickness gauge", "hardness tester", "flow meter",
       "water meter", "gas detector", "metal detector", "clamp meter", "power meter",
       "energy meter", "lux meter", "sound level meter", "ph meter", "tds meter",
       "humidity meter", "moisture meter", "thickness meter", "tachometer", "anemometer",
       "hygrometer", "insulation tester", "voltage tester", "continuity tester", "laser level",
       "spirit level", "olcu aleti", "multimetre*", "kumpas*", "termometre*", "nem olcer*",
       "su olcer*"),
      ("medical", "body", "baby", "meat", "cooking", "food", "kitchen", "fever", "forehead",
       "air flow meter", "mass air flow", "maf", "automobile", "car",
       "aquarium", "pool", "soil", "toy", "oyuncak*", "makeup", "car", "arac*", "oto",
       "bike", "bicycle", "pet", "dog", "cat", "kopek*", "kedi*", "bebek*", "yemek*")),
    # Genel tek kelimeler yalniz yardimci kanit (baslikta 80 altina duser; tek basina yazmaz).
    R("ev-yasam/yapi-market/endustriyel", 80,
      ("hydraulic", "pneumatic", "cnc", "plc", "encoder", "servo")),
    R("ev-yasam/yapi-market/endustriyel", 85,
      ("industrial equipment", "industrial machine", "production line",
       "packaging machine", "filling machine", "labeling machine", "sealing machine",
       "welding machine", "laser cutting", "laser marking", "laser engraving", "lathe",
       "milling machine", "injection molding", "extruder", "crusher", "grinding machine",
       "polishing machine", "bending machine", "hydraulic press", "conveyor", "excavator",
       "forklift", "bulldozer", "construction machinery", "servo motor", "servo drive", "plc",
       "frequency converter", "gear reducer", "gearbox", "linear guide", "ball screw",
       "solenoid valve", "ball valve", "check valve", "butterfly valve", "gate valve",
       "safety valve", "pressure reducing valve", "hydraulic pump", "hydraulic cylinder",
       "hydraulic motor", "hydraulic valve", "hydraulic hose", "hydraulic press", "air cylinder",
       "pneumatic cylinder", "pneumatic valve", "proximity switch", "photoelectric sensor",
       "pressure transmitter", "pressure sensor", "temperature sensor", "flow sensor",
       "level sensor", "rotary encoder", "water pump",
       "vacuum pump", "centrifugal pump", "gear pump", "diaphragm pump", "submersible pump",
       "booster pump", "high pressure pump", "air compressor", "endustriyel*", "hidrolik*",
       "pnomatik*", "tezgah*"),
      ("car", "arac*", "oto", "automobile", "truck", "trucks", "vehicle", "automotive", "suv",
       "bmw", "mercedes", "audi", "volkswagen", "vw", "porsche", "peugeot", "citroen", "renault",
       "opel", "skoda", "fiat", "seat", "kia", "mazda", "subaru", "lexus", "tesla", "dacia",
       "vauxhall", "buick", "geely", "changan", "cadillac", "chrysler", "dodge", "gmc",
       "infiniti", "acura", "jaguar", "saab", "alfa romeo",
       "bike",
       "bicycle", "bisiklet*", "motorcycle", "motosiklet*", "breast", "baby", "bebek*",
       "aquarium", "akvaryum*", "fish", "pool", "pet", "dog", "cat", "kopek*", "kedi*", "toy",
       "oyuncak*", "garden",
       "bahce*", "coffee", "espresso", "kahve*", "kitchen", "food", "makeup", "nail", "tirnak*",
       "hair", "sewing", "dikis*",
       "foot pump", "hand pump", "air pump", "ball pump", "inflator", "fuel pump",
       "oil pump", "engine", "washing machine", "cleaning machine", "massage", "auto parts",
       "auto part", "headlight", "brake", "wrench", "screwdriver", "chuck")),
    R("oto-bahce/bahce/mangal-barbeku", 88,
      ("bbq grill", "barbecue grill", "charcoal grill", "gas grill", "bbq", "barbecue",
       "barbeque", "grill", "mangal*", "barbeku*", "izgara"),
      ("grill pan", "grille", "kidney", "front grill", "radiator", "bumper", "hood", "car",
       "arac*", "oto", "toy", "oyuncak*", "air fryer", "oven", "microwave", "sandwich",
       "toaster", "waffle", "grill cleaner", "pan", "tava*", "makeup", "nail")),
    # --- Alan isaretleri (yalniz baslik, aday degil; karar 0138) ------------------------
    # Kaynak baska bir alani soylerken bu kelimeler basligin o alana ait OLMADIGINI gosterir
    # ("Semiconductor Car Cup Cooler" Kitchen kaynaginda). Yuksek isabetli kelimeler secilir;
    # "auto" (auto shut-off), "wire" (wire whisk), "pet" (PET plastik), "dog"/"toddler"
    # (baski motifi: "Cowardly Dog Pillowcase", cocuk mobilyasi) bilerek YOK.
    # Arac alani ana kategori duzeyinde: "car" oto parca/aksesuar/elektronik kaynaginin hepsini
    # destekler. Arac ureticisi adlari da arac baglamidir ("For Toyota Corolla ...").
    R("oto-bahce", 0,
      ("car", "cars", "vehicle", "vehicles", "automotive", "truck", "trucks", "suv",
       "motorhome", "caravan", "windshield", "obd", "obd2", "key programmer", "arac*",
       "araba*", "toyota", "bmw", "mercedes", "audi", "volkswagen", "vw", "honda", "ford",
       "hyundai", "kia", "nissan", "mazda", "renault", "peugeot", "opel", "skoda", "chevrolet",
       "jeep", "land rover", "volvo", "tesla", "byd", "subaru", "mitsubishi", "lexus",
       "porsche", "citroen", "dacia", "cupra", "chery", "geely", "haval", "zeekr"),
      ("toy car", "car toy", "car shaped", "oyuncak*"), cue=True),
    R("oto-bahce/bahce", 0,
      ("garden", "lawn", "patio", "greenhouse", "backyard", "bahce*"), cue=True),
    R("ev-yasam/yapi-market", 0,
      # Yalin "plug"/"socket" YOK: "EU Plug" (cihaz ozelligi), "Chair Leg Plug", "socket set".
      ("power plug", "plug adapter", "travel adapter", "plug socket", "power socket",
       "wall socket", "socket outlet", "power outlet", "wall outlet", "circuit breaker",
       "relay", "electric shock", "electrical", "junction box", "power strip",
       "extension cord", "surge protector", "voltage protector", "priz*", "sigorta*"),
      cue=True),
    R("elektronik/bilgisayar", 0,
      ("nas", "raid", "server rack", "rack server", "pcie", "pci", "sata",
       "network attached storage", "gpu", "cpu", "computer", "desktop pc", "ethernet", "ddr4",
       "ddr5", "bilgisayar*"),
      ("computer controlled", "computer control"), cue=True),
    R("elektronik/telefon", 0,
      ("phone", "smartphone", "cellphone", "iphone", "telefon*"), cue=True),
    R("elektronik", 0, ("hologram",), cue=True),
)

# --- Surum 7: HB inceleme kuyrugundaki buyuk kume duzeltmeleri -----------------------------
# Yalniz yuksek kesinlikli kurallar; her biri `tests/classify_regression.json` icinde vakaya sahip.
_PHONE_NOT = (
    "case", "cover", "holder", "stand", "screen protector", "charger", "cable", "lens", "mount",
    "strap", "film", "tempered", "glass", "bag", "pouch", "toy", "sticker", "skin", "kilif*",
    "tutucu*", "sarj*", "kablo*", "koruyucu*", "aksesuar*", "yedek*", "uyumlu*", "icin",
    "kulaklik*", "airpods", "adaptor*", "watch", "buds", "tab", "book", "ring", "fit",
    "kamera*", "magsafe", "kordon*", "bileklik*", "saat*", "tablet", "pad",
)
_LAPTOP_NOT = (
    "kilif*", "sticker", "skin", "stand*", "sogutucu*", "klavye*", "keyboard", "laptop canta*",
    "notebook canta*", "sirt canta*", "uyumlu*", "sarj*", "batarya*", "pil", "mentese*", "hinge",
    "monitor*", "kulaklik*", "ekran karti*", "anakart*", "kasa", "kablo*", "hoparlor*",
    "trackpad*", "touchpad*", "top case", "topcase", "lcd", "oem macbook", "guc adaptor*", "hub",
    "dock", "docking", "tablet", "oyun konsolu*", "projeksiyon*", "all in one",
    "case", "cover", "bag", "bags", "sleeve", "protective", "pouch", "backpack", "shell",
    "protector", "film", "screen", "tray", "pad", "lock",
)
_V7_RULES: tuple[Rule, ...] = (
    # Telefon: model adi yeterli; "telefon" kelimesi basliga yazilmaz ("Apple iPhone 17 512 GB").
    R("elektronik/telefon/cep-telefonu", 90,
      ("iphone", "redmi", "poco", "tecno", "nubia", "galaxy", "mobil telefon*",
       "tuslu telefon*"), _PHONE_NOT),
    # "256 GB 8 GB Ram" bellek ikilisi telefon basliginin kalibidir; bilgisayar isaretleri dislar.
    R("elektronik/telefon/cep-telefonu", 88, ("gb ram",),
      _PHONE_NOT + SYSTEM_SIGNALS + WHOLE_PC + (
          "raspberry", "ddr4", "ddr5", "gddr5", "tv", "televizyon*", "oyun konsolu*",
          "ekran karti*", "kasa", "projeksiyon*")),
    # Dizustu: marka + seri adi. "Katana", "Loq" tek basina kullanilmaz (kilic, kisaltma).
    # "Adaptor" bilerek dislayici degil: "MacBook ... + Adaptor" paketi dizustudur (kusur a).
    R("elektronik/bilgisayar/dizustu", 90,
      ("macbook", "matebook", "msi katana", "msi cyborg", "msi modern", "msi prestige",
       "msi thin", "msi vector", "msi stealth", "msi raider", "lenovo loq", "lenovo legion",
       "lenovo yoga", "hp victus", "hp pavilion", "hp elitebook", "hp probook", "elitebook",
       "probook", "acer nitro", "acer aspire", "acer swift", "acer predator", "acer extensa",
       "casper nirvana", "casper excalibur", "monster abra", "monster tulpar", "monster huma",
       "dell inspiron", "dell latitude", "dell vostro", "tuf gaming", "asus expertbook",
       "zephyrus", "vivobook", "ideapad", "thinkpad", "zenbook"), _LAPTOP_NOT),
    R("elektronik/bilgisayar", 85,
      ("gaming sistem", "oem seti", "oem paket*", "hazir tavsiye sistem", "thinkcentre",
       "oyuncu oem*"),
      ("canta*", "kilif*", "stand*", "sogutucu*", "klavye*", "mouse pad", "oem macbook")),
    # Mini fan "tasinabilir sarjli" diye powerbank sanilmaz (kusur b).
    R("ev-yasam/ev-aletleri/kucuk-ev-aletleri", 88,
      ("mini fan", "el fani", "katlanabilir fan"), ("powerbank", "power bank", "kilif*")),
    # Dyson Airwrap basligi/yedek parcasi oto yedek parca degildir (kusur c).
    R("saglik-kozmetik/kisisel-bakim", 90,
      ("airwrap*", "airstrait*", "dyson supersonic", "sac sekillendirici*", "sac sekillendirme*"),
      ("kilif*", "canta*")),
    # Evcil hayvan su pinari/cesmesi ve filtresi (kusur d): "Xenon Smart" marka adi.
    R("petshop", 88, ("su pinari*", "kedi su cesme*", "kopek su cesme*")),
    R("ev-yasam/mutfak/pisirme-gerecleri", 90, ("borcam",), ("kilif*",)),
    R("ev-yasam/mutfak/mutfak-gerecleri", 88,
      ("brita", "su aritma surahi*", "filtreli surahi*")),
    R("anne-bebek/bebek-bakim", 90,
      ("prima premium care", "prima aktif bebek", "prima pants", "kulot bez*", "bantli bez*")),
    R("petshop/kedi", 88, ("kedi konserve*", "kedi odul*", "kedi macun*")),
    R("petshop", 88, ("odul mamasi*", "pro plan", "proplan")),
    R("saglik-kozmetik/saglik", 88,
      ("whey", "protein tozu*", "kreatin*", "bcaa", "gainer"), ("kedi*", "kopek*", "evcil*")),
    R("saglik-kozmetik/kisisel-bakim", 88,
      ("islak havlu*", "islak mendil*", "bakim havlusu*"), ("bebek*", "yenidogan*")),
    R("anne-bebek/bebek-bakim", 88,
      ("islak bebek*", "bebek islak*", "yenidogan islak*", "bebek bakim havlusu*")),
    R("ev-yasam/duzenleme-temizlik", 85, ("temizlik havlusu*",)),
    R("saglik-kozmetik/kozmetik/cilt-bakimi", 85,
      ("la roche posay", "roche posay", "cerave", "bioderma", "avene")),
)


def _tune_v7(rules: tuple[Rule, ...]) -> tuple[Rule, ...]:
    """Surum 7 dislamalari: mevcut kurallarin yanlis eslesmesini onleyen ek dislayici ifadeler."""

    def more(rule: Rule, extra: tuple[str, ...]) -> Rule:
        return Rule(rule.paths, rule.confidence, rule.phrases, rule.exclude + extra,
                    rule.source_only, rule.context, rule.cue)

    out = []
    for rule in rules:
        path = rule.paths[0]
        if path.split("/")[0] != "petshop" and not rule.context and rule.confidence > 0:
            # "Evcil Hayvan ..." basligi baska dalin kuralini (sampuan, canta, tirnak) kazandirmaz.
            rule = more(rule, ("evcil hayvan*",))
        if path.split("/")[0] != "ev-yasam" or not path.startswith("ev-yasam/mutfak"):
            # "Borcam" Pasabahce firin kabidir: "Cantali Tepsi" canta, "Saklama" baska dal olmaz.
            rule = more(rule, ("borcam",)) if rule.confidence > 0 else rule
        if path.split("/")[0:2] != ["saglik-kozmetik", "saglik"]:
            rule = more(rule, ("whey", "kreatin*", "bcaa")) if rule.confidence > 0 else rule
        if path.startswith("moda/"):
            rule = more(rule, ("kulot bez*", "bantli bez*"))  # "Kulot Bez" bebek bezidir
        if path == "ev-yasam/ev-aletleri/kucuk-ev-aletleri":
            # "Nemlendirici" cilt kremidir, nem alma cihazi degil ("CeraVe Nemlendirici Krem").
            rule = more(rule, ("krem*", "losyon*", "cilt*", "cerave", "roche posay"))
        if path == "oto-bahce/oto-yedek-parca":
            rule = more(rule, ("xenon smart", "airwrap", "dyson"))
        elif path == "elektronik/telefon/aksesuar/powerbank":
            rule = more(rule, ("fan", "vantilator*"))
        elif path == "elektronik/guc-batarya/adaptor-guc-kaynagi":
            rule = more(rule, ("macos", "ssd", "freedos"))
        elif path == "ev-yasam/ev-tekstili":
            rule = more(rule, ("islak", "bakim havlusu*", "temizlik havlusu*"))
        out.append(rule)
    return tuple(out)


# Surum 8: HB kor etiketleme olcumu (286 urun) sonrasi genel kalip duzeltmeleri.
_KIDS = ("cocuk*", "kids", "kid", "bebek*")
_V8_RULES: tuple[Rule, ...] = (
    # Bebek bezi/islak mendil markalari: "Sleepy Islak Havlu" ev tekstili/kisisel bakim degildir.
    R("anne-bebek/bebek-bakim", 88, ("sleepy", "pampers", "huggies", "molfix", "canbebe", "bebem"),
      ("mutfak*", "temizlik*", "yuzey*", "easy clean", "petcare", "evcil*", "pet", "kisisel*",
       "kedi*", "kopek*")),
    R("saglik-kozmetik/kisisel-bakim", 88, ("kisisel bakim havlu*", "kisisel bakim islak*")),
    R("anne-bebek/bebek-bakim", 88, ("mayo bez*", "mayo bebek bez*")),
    # "pelus" ingilizce cogul eki kirpilinca "pelu" olur; onek kuralinin yakalayamadigi bosluk.
    R("anne-bebek/oyuncak/pelus", 88, ("pelu*", "yumusak oyuncak*"),
      ("dog", "pet", "cat", "slipper", "slippers", "kopek*", "kedi*", "terlik*", "pillow",
       "evcil hayvan*")),
    # Spor ayakkabi model aileleri ("Samba OG" tek basina ayakkabi dalinda kaliyordu).
    R("moda/ayakkabi/spor-ayakkabi", 88,
      ("samba og", "stan smith", "air force 1", "air max", "gazelle", "superstar"), _KIDS),
    R("moda/canta/capraz-canta", 88, ("capraz askili*",),
      ("kilif*", "telefon*", "kordon*", "kulaklik*", "cuzdan*", "kemer*", "kedi*", "kopek*",
       "evcil*", "hayvan*", "pet")),
    # Wifi adaptoru guc adaptoru degildir; USB wifi alicisi ag urunudur.
    R("elektronik/bilgisayar/ag", 88,
      ("wifi adaptor*", "wi fi adaptor*", "wifi alici*", "usb wifi", "dual band wifi",
       "wifi adapter*")),
    R("elektronik/telefon/aksesuar/sarj-kablo", 88,
      ("magsafe sarj*", "sarj stand*", "apple watch sarj*"),
      ("kilif*", "kutu*", "kablo*")),
    R("elektronik/bilgisayar/dizustu", 90,
      ("dell pro", "dell latitude", "dell inspiron", "dell xps", "probook", "elitebook"),
      ("canta*", "kilif*", "sarj*", "adaptor*", "batarya*", "klavye*")),
    R("moda/erkek-giyim/dis-giyim", 86, ("damatlik*", "damat takim*", "damat kostum*"),
      ("cocuk*", "kids", "bebek*")),
    # IKEA ev urunleri: genel ev dili (yan kelimeler baska dala kayiyordu).
    R("ev-yasam/mutfak/sofra", 88, ("yemek takim*", "kahvalti takim*")),
    R("ev-yasam/banyo", 88, ("tuvalet firca*", "klozet firca*", "banyo firca*")),
    R("ev-yasam/dekorasyon", 88, ("yapay kaktus", "yapay bitki*", "yapay agac*")),
    R("ev-yasam/mutfak/mutfak-gerecleri", 88, ("et tokmag*", "et dovme*")),
    R("ev-yasam/duzenleme-temizlik", 88,
      ("utu masasi*", "cekmece ici*", "cekmece duzenleyici*", "cekmece organizer*")),
    R("ev-yasam/mutfak/saklama", 88, ("sizdirmaz klips*", "gida saklama*", "gida klips*")),
)
_IKEA_FOREIGN_TOPS = ("elektronik", "moda", "saglik-kozmetik", "spor-outdoor", "petshop")
_MEDICAL_BRANDS = ("la roche posay", "roche posay", "cerave", "bioderma", "avene", "eucerin")
_SYSTEM_PARTS = ("ryzen", "rtx*", "geforce", "ssd", "intel", "ekran karti*", "anakart*",
    "celeron", "freedos", "windows", "core i3", "core i5", "core i7", "core ultra")


def _tune_v8(rules: tuple[Rule, ...]) -> tuple[Rule, ...]:
    """Surum 8 dislamalari: mevcut kurallarin yan kelime yuzunden yanlis eslesmesini onler."""

    def more(rule: Rule, extra: tuple[str, ...]) -> Rule:
        return Rule(rule.paths, rule.confidence, rule.phrases, rule.exclude + extra,
                    rule.source_only, rule.context, rule.cue)

    out = []
    for rule in rules:
        path = rule.paths[0]
        top = path.split("/")[0]
        if rule.confidence > 0 and not rule.context:
            if top in _IKEA_FOREIGN_TOPS:
                # IKEA ev urunu basligindaki tek yan kelime (klips, takim, firca, kemer) baska
                # alanin kuralini kazandirmaz; ev dalinin kendi kurallari kalir.
                rule = more(rule, ("ikea",))
            if top != "saglik-kozmetik" or path.startswith("saglik-kozmetik/saglik"):
                rule = more(rule, _MEDICAL_BRANDS)  # CeraVe/La Roche-Posay dermokozmetiktir
        if "islak havlu*" in rule.phrases and top == "saglik-kozmetik":
            rule = more(rule, ("sleepy", "pampers", "huggies", "molfix", "canbebe", "bebem"))
        if path == "petshop/akvaryum":
            rule = more(rule, _SYSTEM_PARTS)  # "Akvaryum Gaming Sistem" bilgisayar kasasidir
        elif path == "kitap-muzik-hobi/kirtasiye-ofis":
            rule = more(rule, _SYSTEM_PARTS + ("wifi",))  # "14 inc Notebook" dizustu
        elif path == "kitap-muzik-hobi/hobi-sanat":
            rule = more(rule, ("tuvalet*",))  # "tuval*" oneki tuvalet fircasini yakalardi
        elif path == "kitap-muzik-hobi/parti":
            rule = more(rule, ("damat*", "slim fit", "saten"))
        elif path == "elektronik/guc-batarya/adaptor-guc-kaynagi":
            rule = more(rule, ("wifi", "wi fi", "usb 3 0", "cift bant", "dual band"))
        elif path == "ev-yasam/aydinlatma":
            rule = more(rule, ("sarj*", "magsafe", "iphone", "airpods", "apple watch"))
        elif path == "spor-outdoor/kamp-outdoor":
            rule = more(rule, ("telefon*", "tuslu*", "android"))
        elif path == "elektronik/akilli-ev":
            rule = more(rule, ("klips*", "sizdirmaz*", "gida*"))
        elif path == "oto-bahce/bahce":
            rule = more(rule, ("yapay kaktus", "yapay bitki*", "yapay agac*"))
        elif path == "ev-yasam/yapi-market/el-aletleri":
            rule = more(rule, ("et tokmag*", "et dovme*"))  # mutfak gerecidir
        elif path == "moda/ayakkabi/gunluk":
            rule = more(rule, ("samba og", "stan smith", "air force 1", "air max", "gazelle",
                               "superstar"))  # model adi spor ayakkabi dalini kazandirir
        out.append(rule)
    return tuple(out)


# Surum 9: HB taze kor etiketleme olcumu (150 urun, kural 8 = %80,7) sonrasi kalip duzeltmeleri.
_V9_RULES: tuple[Rule, ...] = (
    # Dikey supurge basligindaki "Evcil Hayvan Tuyleri" petshop degil supurgedir (asagida petshop
    # kurallarina "supurge*" dislamasi eklenir).
    R("ev-yasam/ev-aletleri/kucuk-ev-aletleri", 88, ("cosori",),
      ("yedek*", "aksesuar*", "kagit*", "kilif*")),
    R("ev-yasam/mutfak/termos-matara", 88, ("termos bardak*", "quencher"),
      ("kilif*", "kapak*", "sorgu*")),
    R("ev-yasam/mutfak/kahve-ekipmanlari", 88, ("turk kahve makine*", "kahve makine*"),
      ("kapsul*", "filtre*", "yedek*")),
    R("ev-yasam/mutfak/mutfak-gerecleri", 88,
      ("tirbuson*", "pizza kesici*", "sise acacag*", "tezgah ustu duzenleyici*"),
      ("kitap*", "oyuncak*")),
    R("ev-yasam/mutfak/sofra", 88, ("tatli tabag*", "amerikan servis*")),
    R("ev-yasam/dekorasyon", 88, ("masa saati*",), ("akilli*", "bileklik*")),
    R("ev-yasam/banyo", 88, ("banyo duzenleyici*",)),
    R("elektronik/bilesen", 88, ("lcd ekran modul*", "tft lcd*"), ("telefon*", "tablet*")),
    R("elektronik/bilgisayar", 88,
      ("all in one pc", "all in one bilgisayar*", "ideacentre", "gaming desktop*",
       "gaming masaustu*"),
      ("canta*", "kilif*", "klavye*", "fare*", "mouse*", "aksesuar*", "stand*")),
)


def _tune_v9(rules: tuple[Rule, ...]) -> tuple[Rule, ...]:
    """Surum 9 dislamalari: "evcil hayvan tuyleri icin" diyen supurge/aksesuar petshop sayilmaz."""
    out = []
    for rule in rules:
        if rule.paths[0] == "ev-yasam/ev-aletleri/supurge" and "supurge*" in rule.phrases:
            # "Evcil Hayvan Tuyleri icin" diyen dikey supurge yine supurgedir.
            rule = Rule(rule.paths, rule.confidence, rule.phrases,
                        tuple(x for x in rule.exclude if x != "evcil hayvan*"),
                        rule.source_only, rule.context, rule.cue)
        is_pet = rule.paths[0].startswith("petshop") and rule.paths[0] != "petshop/akvaryum"
        if rule.confidence > 0 and not rule.context and is_pet:
            rule = Rule(rule.paths, rule.confidence, rule.phrases,
                        rule.exclude + ("supurge*", "vacuum"), rule.source_only, rule.context,
                        rule.cue)
        out.append(rule)
    return tuple(out)



# Surum 10: HB ikinci taze kor etiketleme olcumu (150 urun, kural 9 = %78,7; atananlarda %97,5)
# sonrasi: kapsama bosluklari (buyuk ev aleti, mobilya, bahce mobilyasi, konsol/oyun kolu).
_APPLIANCE_X = ("yedek*", "filtre*", "kumanda*", "uyumlu", "magnet*", "organizer*", "duzenleyici*",
    "poset*", "raf", "kapak*", "kilif*", "aksesuar*", "oyuncak*", "oto*", "arac*", "temizleyici*")
_V10_RULES: tuple[Rule, ...] = (
    R("ev-yasam/ev-aletleri", 88,
      ("duvar tipi klima*", "split klima*", "inverter klima*", "btu", "buzdolabi*"),
      _APPLIANCE_X),
    R("ev-yasam/mobilya", 90,
      ("calisma masasi*", "bilgisayar masasi*", "koltuk takimi*", "kose koltuk*", "yatak seti*",
       "tv unitesi*", "gardirop*", "sifonyer*", "komodin*", "yemek masasi*"),
      ("bahce*", "balkon*", "kamp*", "oyuncak*", "bebek*", "cocuk*", "kilif*", "ikea", "ayak*",
       "laptop", "notebook", "stand*", "sehpa*")),
    R("oto-bahce/bahce", 90,
      ("bahce balkon*", "bahce masa*", "bahce sandalye*", "bahce mobilya*", "balkon masa*",
       "aluminyum oturma grubu*", "bahce oturma*"), ("oyuncak*", "cocuk*", "kilif*")),
    R("elektronik/oyun/konsol", 88,
      ("playstation 5 slim*", "playstation 5 digital*", "xbox series*"),
      ("uyumlu", "sogutucu*", "stand*", "kilif*", "skin*", "aksesuar*", "tetik*", "oyun diski*")),
    R("elektronik/oyun/aksesuar", 88, ("oyun kolu*", "joystick*", "tetik joystick*")),
    # "Okul oncesi spor ayakkabi" cocuk ayakkabisidir (kadin/erkek spor ayakkabi dali degil).
    R("anne-bebek/cocuk-giyim", 92, ("okul oncesi*",),
      ("kitap*", "oyuncak*", "egitim*", "kirtasiye*")),
)


def _tune_v10(rules: tuple[Rule, ...]) -> tuple[Rule, ...]:
    """Surum 10 dislamalari: kasiklik bahce dalina, mobilya basliklari bilgisayara gitmez."""
    out = []
    for rule in rules:
        path = rule.paths[0]
        if rule.confidence > 0 and not rule.context:
            if path == "oto-bahce/bahce":
                rule = Rule(rule.paths, rule.confidence, rule.phrases,
                            rule.exclude + ("kasiklik*",), rule.source_only, rule.context, rule.cue)
            elif path.startswith("moda/ayakkabi"):
                rule = Rule(rule.paths, rule.confidence, rule.phrases,
                            rule.exclude + ("okul oncesi*",),
                            rule.source_only, rule.context, rule.cue)
            elif path == "ev-yasam/mobilya":
                rule = Rule(rule.paths, rule.confidence, rule.phrases,
                            rule.exclude + ("bahce*", "balkon*"),
                            rule.source_only, rule.context, rule.cue)
            elif path == "elektronik/bilgisayar":
                rule = Rule(rule.paths, rule.confidence, rule.phrases,
                            rule.exclude + ("calisma masasi*", "bilgisayar masasi*"),
                            rule.source_only, rule.context, rule.cue)
        out.append(rule)
    return tuple(out)


# Surum 11: HB ucuncu taze kor etiketleme olcumu (150 urun, kural 10 = %75,3; atananlarda %90,4)
# sonrasi: buyuk ev aletleri, TV, mobilya, monitor/bellek, aydinlatma, oyun aksesuari.
_NOT_PRODUCT = ("yedek*", "filtre*", "uyumlu", "icin", "tuy*", "pati*", "torba*", "topu*",
    "deterjan*", "hortum*", "aksesuar*", "oyuncak*", "kilif*", "temizleyici*")
_V11_RULES: tuple[Rule, ...] = (
    R("ev-yasam/ev-aletleri", 88,
      ("camasir makinesi", "bulasik makinesi", "ankastre*", "no frost*", "nofrost*",
       "kombi no frost"),
      _NOT_PRODUCT),
    R("ev-yasam/ev-aletleri/kucuk-ev-aletleri", 94,
      ("cay makinesi", "cay makineleri", "cay otomati*", "cay demleme*"),
      _NOT_PRODUCT + ("kasik*", "bardak*")),
    R("elektronik/tv-goruntu", 88, ("qled*", "oled tv", "led tv", "smart tv", "televizyon*"),
      _NOT_PRODUCT + ("ekran koruyucu*", "aski*", "stand*", "duvar*", "koruyucu*", "tutucu*")),
    R("ev-yasam/mobilya", 90,
      ("baza*", "kose takimi*", "sandikli*", "kitaplik*", "tv sehpasi*", "ayakkabilik*"),
      ("bahce*", "balkon*", "kamp*", "oyuncak*", "bebek*", "cocuk*", "kilif*", "ikea", "laptop")),
    R("elektronik/bilgisayar", 94, ("freesync*", "uhd monitor*", "qhd monitor*", "curved monitor*"),
      ("kol*", "stand*", "aski*", "aparat*", "kilif*", "tv", "laptop", "notebook")),
    R("elektronik/bilgisayar/bilesen", 88, ("sodimm*", "so dimm*", "ddr4 bellek*", "ddr5 bellek*"),
      ("ssd", "intel", "ryzen", "laptop", "notebook")),
    R("elektronik/oyun/aksesuar", 96,
      ("xbox sarj*", "oyun ve sarj kiti*", "xbox kontrolcu*", "dualsense sarj*")),
    R("ev-yasam/aydinlatma", 88, ("plafonyer*", "avize*", "aplik*"), ("oyuncak*", "kilif*")),
    R("saglik-kozmetik/kozmetik/parfum", 88, ("vucut spreyi*", "body mist*"), ("oyuncak*",)),
)

def _tune_v11(rules: tuple[Rule, ...]) -> tuple[Rule, ...]:
    """Surum 11 dislamalari: cay makinesi sofra, monitor hoparlor, oyun sarj kiti sarj degil."""
    extra = {
        "ev-yasam/mutfak/sofra": ("cay makinesi", "cay makineleri", "cay otomati*"),
        "elektronik/ses/hoparlor": ("freesync*", "g sync"),
        "elektronik/telefon/aksesuar/sarj-kablo": ("xbox*", "dualsense*", "playstation*", "ps5*"),
    }
    out = []
    for rule in rules:
        more = extra.get(rule.paths[0])
        if more and rule.confidence > 0 and not rule.context:
            rule = Rule(rule.paths, rule.confidence, rule.phrases, rule.exclude + more,
                        rule.source_only, rule.context, rule.cue)
        out.append(rule)
    return tuple(out)

_BASE = _tune_v9(_tune_v8(_tune_v7(RULES + _V7_RULES)) + _V8_RULES) + _V9_RULES
RULES = _tune_v11(_tune_v10(_BASE) + _V10_RULES) + _V11_RULES
# fmt: on

#: Cihaz kategorileri (karar 0138): bir kaynak bolumu parca/aksesuar diyorsa ("Laptop Parts &
#: Accessories", "Power Tool Parts") urun cihazin KENDISI degildir; bu yollara eslenmez.
DEVICE_PATHS: frozenset[str] = frozenset(
    {
        "elektronik/telefon/cep-telefonu",
        "elektronik/bilgisayar/dizustu",
        "elektronik/bilgisayar/tablet",
        "elektronik/kamera",
        "elektronik/kamera/aksiyon-kamerasi",
        "elektronik/kamera/guvenlik-kamerasi",
        "elektronik/kamera/drone",
        "elektronik/oyun",
        "elektronik/oyun/konsol",
        "elektronik/tv-goruntu",
        "elektronik/tv-goruntu/projeksiyon",
        "elektronik/tv-goruntu/medya-oynatici",
        "elektronik/ses/kulaklik",
        "elektronik/ses/kulaklik/kablosuz",
        "elektronik/ses/kulaklik/oyuncu",
        "elektronik/ses/kulaklik/kablolu",
        "elektronik/ses/hoparlor",
        "elektronik/ses/mikrofon",
        "elektronik/giyilebilir/akilli-saat",
        "elektronik/giyilebilir/akilli-bileklik",
        "ev-yasam/ev-aletleri",
        "ev-yasam/ev-aletleri/kucuk-ev-aletleri",
        "ev-yasam/ev-aletleri/supurge",
        "ev-yasam/yapi-market/elektrikli-aletler",
        # Alet parcasi ("Chuck for Rotary Hammer") aletin kendisi degildir.
        "ev-yasam/yapi-market/el-aletleri",
    }
)

#: Is makinesi/agir ekipman sozcukleri (katlanmis, tekil): arac parcasi kaynaginda baslik YALNIZ
#: vana/pompa/sensor gibi bilesen diyorsa urun oto parcasidir; bu sozcuklerden biri varsa makinedir
#: ("Solenoid Valve for Excavator" -> endustriyel; "Solenoid Valve for BMW" -> oto parca).
MACHINERY_WORDS = frozenset(
    {
        "excavator", "forklift", "loader", "bulldozer", "tractor", "crane", "backhoe", "komatsu",
        "caterpillar", "kubota", "cummins", "hitachi", "doosan", "sany", "xcmg", "liugong",
        "hydraulic", "generator", "welding", "compressor", "machinery",
    }
)  # fmt: skip

#: Yalniz "aksesuar" diyen (parca demeyen) kaynak bolumu icin cihazin aksesuar dali.
ACCESSORY_OF: dict[str, str] = {
    "elektronik/telefon/cep-telefonu": "elektronik/telefon/aksesuar",
    "elektronik/bilgisayar/dizustu": "elektronik/bilgisayar/aksesuar",
    "elektronik/bilgisayar/tablet": "elektronik/bilgisayar/aksesuar",
    "elektronik/kamera": "elektronik/kamera/aksesuar",
    "elektronik/kamera/aksiyon-kamerasi": "elektronik/kamera/aksesuar",
    "elektronik/kamera/guvenlik-kamerasi": "elektronik/kamera/aksesuar",
    "elektronik/kamera/drone": "elektronik/kamera/aksesuar",
    "elektronik/oyun": "elektronik/oyun/aksesuar",
    "elektronik/oyun/konsol": "elektronik/oyun/aksesuar",
}

#: Kaynak bolumu kelimeleri (katlanmis, tekil): parca ve aksesuar isaretleri.
PART_WORDS = frozenset({"part", "spare", "replacement"})
ACCESSORY_WORDS = frozenset({"accessory", "accessorie"})
#: Baslikta uyumluluk isareti: "Suitable for", "Applicable To", "Compatible with".
COMPAT_WORDS = frozenset({"suitable", "applicable", "compatible"})


#: Ana urune bagli aksesuar dallari (karar 0142): kaynak bu dali soyluyorsa baslik ana urunu
#: (ya da dalin kendi kuralini) anmalidir. "Baby Strollers & Accessories" kovasindaki mama
#: sandalyesi minderi bebek arabasi aksesuari degildir. Yeni dal ancak olcumle eklenir.
ACCESSORY_HOSTS: dict[str, tuple[str, ...]] = {
    "anne-bebek/bebek-arabasi/aksesuar": (
        "stroller",
        "pram",
        "pushchair",
        "buggy",
        "baby carriage",
        "bebek arabasi",
        "puset",
    ),
}

#: Aksesuar dallari: cihaz markasi (Apple, Samsung, Xiaomi...) bu kategorilerde URUNUN markasi
#: olarak basliktan YAZILMAZ ("Samsung Galaxy S24 Kılıf" cogunlukla ucuncu taraftir).
ACCESSORY_PREFIXES: tuple[str, ...] = (
    "elektronik/telefon/aksesuar",
    "elektronik/giyilebilir/kordon",
    "elektronik/bilgisayar/aksesuar",
    "elektronik/kamera/aksesuar",
    "elektronik/oyun/aksesuar",
    # Oto parca/aksesuar (karar 0138): "Toyota Corolla Headlight" ucuncu taraf parcadir.
    "oto-bahce/oto-aksesuar",
    "oto-bahce/oto-yedek-parca",
    "oto-bahce/oto-elektronik",
    "oto-bahce/tekne-deniz",
)

# fmt: off
#: Arama ve sohbet sozlugu (lexicon kind='category'): Turkce yuzey -> yol. Agirlik = yol
#: derinligi; ayni sorguda birden fazla kategori gecerse en derin olan secilir
#: ("mutfak için kahve ekipmanları" -> kahve ekipmanlari). `classify lexicon --apply` yazar.
LEXICON: dict[str, tuple[str, ...]] = {
    "elektronik": ("elektronik",),
    "elektronik/telefon/cep-telefonu": ("cep telefonu", "akıllı telefon", "telefon"),
    "elektronik/telefon/aksesuar": ("telefon aksesuarı", "telefon aksesuarları"),
    "elektronik/telefon/aksesuar/kilif": ("telefon kılıfı", "kılıf", "kılıfı"),
    "elektronik/telefon/aksesuar/ekran-koruyucu": ("ekran koruyucu", "kırılmaz cam"),
    "elektronik/telefon/aksesuar/sarj-kablo": ("şarj cihazı", "şarj aleti", "şarj kablosu",
                                               "hızlı şarj"),
    "elektronik/telefon/aksesuar/powerbank": ("powerbank", "taşınabilir şarj"),
    "elektronik/telefon/aksesuar/tutucu": ("telefon tutucu",),
    "elektronik/ses/kulaklik": ("kulaklık", "kulaklığı"),
    "elektronik/ses/kulaklik/kablosuz": ("kablosuz kulaklık", "kablosuz kulaklığı",
                                         "bluetooth kulaklık", "bluetooth kulaklığı"),
    "elektronik/ses/kulaklik/oyuncu": ("oyuncu kulaklığı", "oyuncu kulaklık",
                                       "gaming kulaklık", "oyun kulaklığı"),
    "elektronik/ses/kulaklik/kablolu": ("kablolu kulaklık",),
    "elektronik/ses/hoparlor": ("hoparlör", "bluetooth hoparlör"),
    "elektronik/ses/mikrofon": ("mikrofon",),
    "elektronik/bilgisayar/dizustu": ("laptop", "dizüstü bilgisayar"),
    "elektronik/bilgisayar/tablet": ("tablet",),
    "elektronik/bilgisayar/klavye-mouse": ("klavye", "mouse"),
    "elektronik/bilgisayar/depolama": ("usb bellek", "hafıza kartı", "harici disk"),
    "elektronik/giyilebilir/akilli-saat": ("akıllı saat",),
    "elektronik/giyilebilir/akilli-bileklik": ("akıllı bileklik",),
    "elektronik/giyilebilir/kordon": ("saat kordonu", "akıllı saat kordonu"),
    "elektronik/kamera/aksiyon-kamerasi": ("aksiyon kamerası",),
    "elektronik/kamera/guvenlik-kamerasi": ("güvenlik kamerası", "ip kamera"),
    "elektronik/kamera/drone": ("drone",),
    "elektronik/tv-goruntu/projeksiyon": ("projeksiyon", "projektör"),
    "elektronik/oyun/konsol": ("oyun konsolu",),
    "elektronik/oyun/aksesuar": ("oyun kolu", "gamepad"),
    "ev-yasam/mutfak": ("mutfak",),
    "ev-yasam/mutfak/kahve-ekipmanlari": ("kahve ekipmanları", "kahve ekipmanı",
                                          "kahve makinesi", "kahve öğütücü"),
    "ev-yasam/mutfak/pisirme-gerecleri": ("pişirme gereçleri", "tencere", "tava"),
    "ev-yasam/mutfak/termos-matara": ("termos", "matara"),
    "ev-yasam/aydinlatma": ("aydınlatma", "lamba", "avize"),
    "ev-yasam/ev-aletleri/supurge": ("süpürge", "robot süpürge"),
    "moda/kadin-giyim": ("kadın giyim",),
    "moda/kadin-giyim/elbise": ("elbise",),
    "moda/erkek-giyim": ("erkek giyim",),
    "moda/ayakkabi": ("ayakkabı",),
    "moda/ayakkabi/spor-ayakkabi": ("spor ayakkabı", "spor ayakkabısı", "sneaker"),
    "moda/ayakkabi/bot": ("bot", "çizme"),
    "moda/canta": ("çanta",),
    "moda/canta/omuz-cantasi": ("omuz çantası", "omuz çantaları"),
    "moda/canta/capraz-canta": ("çapraz çanta", "çapraz askılı çanta"),
    "moda/canta/el-cantasi": ("el çantası",),
    "moda/canta/sirt-cantasi": ("sırt çantası",),
    "moda/canta/cuzdan": ("cüzdan",),
    "moda/canta/valiz": ("valiz", "bavul"),
    "moda/aksesuar/taki": ("takı", "kolye", "küpe", "yüzük"),
    "moda/aksesuar/saat": ("kol saati",),
    "moda/aksesuar/gunes-gozlugu": ("güneş gözlüğü",),
    "saglik-kozmetik/kozmetik/makyaj": ("makyaj",),
    "saglik-kozmetik/kozmetik/cilt-bakimi": ("cilt bakımı",),
    "saglik-kozmetik/kozmetik/parfum": ("parfüm",),
    "anne-bebek/oyuncak": ("oyuncak",),
    "spor-outdoor/fitness": ("fitness",),
    "spor-outdoor/kamp-outdoor": ("kamp malzemesi", "çadır"),
    "spor-outdoor/bisiklet": ("bisiklet",),
    # karar 0139
    "elektronik/guc-batarya": ("güç ve batarya",),
    "elektronik/guc-batarya/batarya": ("pil", "batarya", "lityum pil", "akü"),
    "elektronik/guc-batarya/sarj-cihazi": ("pil şarj cihazı", "batarya şarj cihazı"),
    "elektronik/guc-batarya/adaptor-guc-kaynagi": ("adaptör", "güç kaynağı", "trafo"),
    "ev-yasam/yapi-market/elektrik-tesisati": ("elektrik tesisatı", "sigorta", "şalter"),
    "ev-yasam/yapi-market/olcum-aletleri": ("ölçü aleti", "multimetre", "test cihazı"),
    "ev-yasam/yapi-market/alet-yedek-parca": ("alet yedek parçası", "matkap ucu"),
    "anne-bebek/bebek-arabasi": ("bebek arabası", "puset"),
    "anne-bebek/bebek-arabasi/aksesuar": ("bebek arabası aksesuarı",),
    "oto-bahce/bahce/mangal-barbeku": ("mangal", "barbekü"),
    # karar 0141
    "oto-bahce/tekne-deniz": ("tekne", "tekne parçası", "deniz aracı"),
    "saglik-kozmetik/kisisel-bakim/banyo-vucut": ("duş jeli", "banyo ve vücut bakımı"),
    "kitap-muzik-hobi/masa-kart-oyunlari": ("kutu oyunu", "kart oyunu", "masa oyunu"),
    # karar 0142
    "moda/canta/spor-seyahat-cantasi": ("spor çantası", "seyahat çantası"),
}

#: Arama esanlamlari (kind='synonym'): AliExpress basliklari Ingilizcedir. Ayni `normalized`
#: degerini paylasan yuzeyler metin kapisinda alternatif olur (0020/0087 ile ayni bicim).
SYNONYMS: tuple[tuple[str, str], ...] = (
    ("kadın", "kadin"), ("women", "kadin"), ("womens", "kadin"), ("ladies", "kadin"),
    ("oyuncu", "oyuncu"), ("gaming", "oyuncu"),
    ("omuz", "omuz"), ("shoulder", "omuz"),
)
# fmt: on


def all_paths() -> set[str]:
    paths: set[str] = set()
    for rule in RULES:
        paths.update(rule.paths)
    paths.update(LEXICON)
    paths.update(ACCESSORY_PREFIXES)
    paths.update(DEVICE_PATHS)
    paths.update(ACCESSORY_OF.values())
    paths.update(ACCESSORY_HOSTS)
    return paths
