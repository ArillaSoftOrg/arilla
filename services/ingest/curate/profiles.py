"""50 trendin anlamsal secim profilleri (karar 0077).

Bu dosya VERIDIR: urun kimligi/baslik/marka yazilmaz, yalnizca terimler. Urunler
her calistirmada GERCEK katalogdan secilir. Terimler katlanmis (ASCII, kucuk
harf) yazilir; "$" ile biten terim kelimenin tamamini ister (bkz. `text.py`).

Kabul kurali: urun bir `slots` ogesine (baslikta TUR ifadesi VE izinli alt
kategori) uymak zorundadir; `core` yalniz ek TEMA sinyalidir. Terimler tam
kelimedir (+ Turkce cekim eki); "*" bilincli govde eslesmesidir.

Muhafazakar kural: bir trendi besleyecek GUVENILIR sinyal katalogda yoksa
profil `core` ve `slots` bos birakilir (`note` nedenini soyler). Alakasiz urunle doldurmak
yerine trend bos kalir ve arayuzde gorunmez.
"""

from __future__ import annotations

from dataclasses import replace

from curate.selection import Profile, Slot
from curate.text import matches

SKIN = ("saglik-kozmetik",)
#: Giyim bazi feed'lerde `spor-outdoor` altinda (production: North Sails, For Fun);
#: moda trendleri her ikisine bakar. Termos/bardak gurultusu `_finalize`da elenir.
MODA = ("moda", "spor-outdoor")
EV = ("ev-yasam",)

#: Kozmetik kategorisine sizan gida/takviye/sac/parfum urunleri: cilt ve makyaj
#: trendlerinin hicbirinde yeri yok.
BEAUTY_NOISE = (
    "sampuan",
    "parfum",
    "edp",
    "edt",
    "unu$",
    "granola",
    "kapsul",
    "tablet",
    "solgar",
    "kolajen tablet",
    "protein",
    "organik nohut",
    "tirnak",
    "dis temizle",
    "dis macun",
    "dis fircasi",
    "sac ",
    "sac$",
    "saclar",
    "deodorant",
    "antiperspirant",
    "roll-on",
    "invisible dry",
    "banyo",
    "bebek",
    "pediatrik",
    "cocuk",
)
#: Bebek/yapi urunleri ev trendlerine sizmasin.
HOME_NOISE = ("bebek", "grohe", "batarya", "lavabo", "dus ", "sabunluk", "musluk", "test")

DRESSY_NOISE = ("sneaker", "sweat", "spor", "bikini", "mayo", "tisort", "sort$")

# --- Alt kategori yollari (0089 agaci) ---------------------------------------
KADIN = "moda/kadin-giyim"
ERKEK = "moda/erkek-giyim"
SPOR_GIYIM = "spor-outdoor/spor-giyim"
AYAKKABI = "moda/ayakkabi"
CANTA = "moda/canta"
AKSESUAR = "moda/aksesuar"
C_UST = (f"{KADIN}/ust-giyim", f"{ERKEK}/ust-giyim", SPOR_GIYIM)
C_ALT = (f"{KADIN}/alt-giyim", f"{ERKEK}/alt-giyim", SPOR_GIYIM)
C_DIS = (f"{KADIN}/dis-giyim", f"{ERKEK}/dis-giyim", *C_UST)
C_ELBISE = (f"{KADIN}/elbise",)
C_PLAJ = (f"{KADIN}/mayo-bikini", f"{ERKEK}/alt-giyim", f"{KADIN}/elbise", "ev-yasam/ev-tekstili")
SKINCARE = "saglik-kozmetik/kozmetik/cilt-bakimi"
MAKEUP = "saglik-kozmetik/kozmetik/makyaj"
TEKSTIL = "ev-yasam/ev-tekstili"
AYDINLATMA = "ev-yasam/aydinlatma"
DEKOR = "ev-yasam/dekorasyon"
MOBILYA = "ev-yasam/mobilya"
DUZEN = "ev-yasam/duzenleme-temizlik"
MUTFAK = "ev-yasam/mutfak"

# --- Urun turu ifadeleri (BASLIK; tam kelime + cekim eki) --------------------
T_UST = (
    "tisort",
    "t-shirt",
    "tshirt",
    "sweatshirt",
    "gomlek",
    "kazak",
    "hirka",
    "triko",
    "bluz",
    "bodysuit",
    "atlet",
    "yelek",
    "suveter",
)
T_ALT = (
    "pantolon",
    "jean",
    "jeans",
    "denim pantolon",
    "kot pantolon",
    "etek",
    "sort",
    "esofman alti",
    "tayt",
)
T_DIS = (
    "mont",
    "kaban",
    "parka",
    "trenc",
    "trenckot",
    "trench",
    "ceket",
    "blazer",
    "yagmurluk",
    "ruzgarlik",
    "palto",
    "pardesu",
    "kurk",
)
T_ELBISE = ("elbise", "abiye")
T_BOT = ("bot", "cizme", "postal")
_SNEAKER_T = ("sneaker", "spor ayakkabi")
T_TOPUKLU = ("topuklu", "stiletto", "pump", "abiye ayakkabi")
T_SNEAKER = ("sneaker", "spor ayakkabi")
T_AYAKKABI = (
    *T_BOT,
    *T_TOPUKLU,
    *T_SNEAKER,
    "loafer",
    "oxford",
    "babet",
    "sandalet",
    "ayakkabi",
)
T_AKSESUAR = ("atki", "sal", "bere", "eldiven", "boyunluk", "sapka")
#: Canta turu sayilmayanlar: cihaz, yemek ve makyaj cantalari.
NOT_CANTA = (
    "yemek",
    "beslenme",
    "termos",
    "makyaj",
    "kozmetik",
    "airwrap",
    "airstrait",
    "dyson",
    "organizer",
    "organizeri",
)
#: "Havlu"/"paspas" gecen ama ev tekstili olmayanlar.
NOT_TEKSTIL = (
    "radyator",
    "havlupan",
    "petek",
    "temizlik havlusu",
    "yuzey temizlik",
    "islak",
    "mendil",
    "kurutucu",
    "yikama",
    "kaydirmazi",
    "kaydirmaz",
    "isitici",
    "yatak hali",
    "firca",
    "saha",
    "zemin",
    "yagli",
    "yaprak",
    "bileklik",
    "bilekligi",
)
NOT_PLAJ = ("mayo bez", "bebek bez", "kislik", "ev terligi", "cadir", "kulot")
NOT_MAKYAJ = ("ruj", "fondoten", "allik", "kapatici", "maskara", "lip", "goz kalemi")
T_BAKIM = (
    "krem",
    "cream",
    "serum",
    "ampul",
    "ampoule",
    "losyon",
    "lotion",
    "jel",
    "gel",
    "tonik",
    "toner",
    "essence",
    "maske",
    "mask",
    "moisturi*",
    "nemlendirici",
    "balm",
    "stick",
    "fluid",
    "emulsiyon",
    "solution",
    "ped",
    "pad",
    "temizleyici",
    "temizleme",
    "kopugu",
)
T_MAKYAJ = (
    "maskara",
    "kas jeli",
    "kas kalemi",
    "ruj",
    "allik",
    "blush",
    "blusher",
    "pudra",
    "kapatici",
    "eyeliner",
    "bb krem",
    "cc krem",
    "fondoten",
    "highlighter",
    "tint",
    "tone up",
    "cushion",
)


#: "Topuklu" bir ozelliktir: topuklu bot/yagmur botu davet ayakkabisi degildir.
NOT_DAVET_AYAKKABI = ("bot", "cizme", "postal", "dolgu topuk*", "terlik")


#: Gunluk/yazlik giyim davet koleksiyonuna girmez.
CASUAL_DRESS = ("yazlik", "gunluk", "sile bezi", "muslin", "polo yaka")
#: Outdoor canta ofis/aksam koleksiyonuna girmez.
OUTDOOR_BAG = ("bel cantasi", "bel ve omuz", "spor cantasi", "kamp")


#: Yedek parca, tamir kiti ve baglanti aksesuari: hicbir koleksiyonun konusu degil.
PARTS = (
    "tamir kiti", "yedek", "konnektor", "aksesuar seti", "aparati", "yuzey temizle*",
    "temizlik havlusu", "temizleme havlusu",
)  # fmt: skip
#: Guzellik koleksiyonlarinda alet ve vucut urunu istenmez.
BEAUTY_TOOLS = ("sunger$", "firca$", "aplikator$", "komedon", "vucut kremi", "vucut losyonu")
#: Kategorisiz urunu tek basina kabul ettirebilen, urun turunu kesin soyleyen ifadeler.
STRONG = (
    "basic tisort", "oversize tisort", "kadin tisort", "erkek tisort", "yaka tisort", "tisort",
    "t-shirt", "tshirt", "sweatshirt", "triko kazak", "yaka kazak", "kadin kazak", "erkek kazak",
    "kadin gomlek", "erkek gomlek", "triko hirka", "jean pantolon", "kot pantolon",
    "wide leg jean", "straight jean", "kumas pantolon", "palazzo pantolon", "mini etek",
    "midi etek", "kalem etek", "sort etek", "midi elbise", "maxi elbise", "mini elbise",
    "abiye elbise", "trenckot", "kapitone mont", "sisme mont", "kadin mont", "erkek mont",
    "blazer ceket", "spor ayakkabi", "chelsea bot", "postal bot", "topuklu ayakkabi", "stiletto",
    "loafer", "omuz cantasi", "capraz canta", "sirt cantasi", "el cantasi", "seyahat cantasi",
    "lambader", "masa lambasi", "abajur", "kirlent", "dekoratif vazo",
    "mat ruj", "likit ruj", "lipstick", "fondoten", "maskara", "allik", "lip tint", "lip gloss",
    "yuz kremi", "nemlendirici krem", "cilt serumu", "gunes kremi", "yuz temizleme",
    "el kremi", "dudak balmi", "gaming mouse", "kablosuz mouse", "wireless mouse",
    "mekanik klavye", "klavye mouse seti", "mouse pad", "mousepad", "masaustu organizer",
)  # fmt: skip

#: Tur basina esnek ust sinirlar. Tek ture odaklanan koleksiyonlar (kot, bol paca, kazak,
#: cilt bakimi) bilerek listede yok.
_BOT = ("bot", "cizme", "postal")
_SNEAKER_T = ("sneaker", "spor ayakkabi")
_CANTA_T = ("canta", "cantasi", "clutch", "tote")
_TISORT = ("tisort", "t-shirt", "tshirt", "sweatshirt")
_SUPURGE = ("supurge",)
_SAKLAMA = ("organizer", "duzenleyici", "saklama kutusu", "hurc")
_LAMBA = ("avize", "lambader", "abajur", "masa lambasi", "sarkit", "lamba", "lambasi")
_BEACH = ((("sort etek",), 5), (("elbise",), 8), (("sapka",), 4), (("sandalet", "terlik"), 6))
LIMITS: dict[str, tuple] = {
    "masa-basinda-daha-keyifli": (
        (("klavye",), 8),
        (("mouse pad", "mousepad"), 4),
        (("mouse",), 6),
        (_SAKLAMA, 4),
    ),
    "ogrenci-evi-kurtaricilari": ((_SUPURGE, 4), (_SAKLAMA, 6)),
    "yeni-eve-cikanlar-icin": ((_SUPURGE, 4), (_LAMBA, 6), (_SAKLAMA, 6)),
    "evi-daha-pahali-gosteren-seyler": (
        (("avize", "sarkit"), 4),
        (("lambader",), 3),
        (("vazo", "mumluk"), 3),
        (("perde", "kirlent", "yastik kilifi", "hali", "kilim"), 6),
        (("abajur", "masa lambasi"), 3),
        (("ayna", "tablo"), 3),
    ),
    "kucuk-eve-buyuk-fikirler": ((("masa", "sandalye"), 6), (_SAKLAMA, 8)),
    "kahve-kosesi-kuruyoruz": (
        (("makinesi", "cezve", "french press"), 10),
        (("fincan", "kupa"), 8),
        (("kahve",), 8),
    ),
    "sahile-giderken": ((("gunes gozlugu",), 4), (("sandalet", "terlik"), 4)),
    "ege-yazi": _BEACH,
    "tatile-cikmadan-once": _BEACH,
    "ise-donus-kombinleri": ((_CANTA_T, 5),),
    "5-dakikada-hazir": ((("ruj", "lipstick"), 8), (("fondoten",), 5)),
    "kyk-odasinin-olmazsa-olmazlari": (
        (("calisma masasi", "bilgisayar masasi"), 4),
        (_SAKLAMA, 6),
    ),
    "ofisten-aksam-yemegine": ((_CANTA_T, 6), (("elbise",), 12)),
    "hafta-sonu-kacamagi": (
        (("canta", "cantasi", "valiz"), 8),
        (("sweatshirt", "esofman alti"), 5),
        (("sneaker", "spor ayakkabi"), 5),
        (("gunes gozlugu",), 4),
    ),
    "kampus-kombinleri": ((_TISORT, 8), (_SNEAKER_T, 6)),
    "her-gun-giyilecekler": ((_TISORT, 10),),
    "bir-dolap-onlarca-kombin": ((_TISORT, 8),),
    "havalar-sogurken": ((_BOT, 8), (("tayt",), 6), (("atki", "sal"), 6)),
    "kis-gelmeden-al": ((_BOT, 8), (("tayt",), 6), (("atki", "sal"), 6)),
    "sonbahara-hazir-misin": ((_BOT, 8),),
    "yagmurlu-gunler-icin": ((_BOT, 8), (_CANTA_T, 8)),
    "mezuniyet-icin-ne-giyilir": ((("topuklu", "stiletto", "pump"), 10),),
    "bayramlik-bakmaya-baslayanlara": ((("topuklu", "stiletto", "pump"), 10),),
}
#: Cesitlilik siniri sonrasi tamamlanacak en kucuk liste (varsayilan 8).
FLOORS = {
    "evi-daha-pahali-gosteren-seyler": 4,
    "sahile-giderken": 4,
    "hafta-sonu-kacamagi": 4,
    "ege-yazi": 12,
    "tatile-cikmadan-once": 12,
}


def _slot(types, categories, uncategorized=False, not_types=()):
    return Slot(tuple(types), tuple(categories), uncategorized, tuple(not_types))


def _skin() -> tuple[Slot, ...]:
    return (_slot(T_BAKIM, (SKINCARE,), not_types=NOT_MAKYAJ),)


def _canta(types=("canta", "clutch", "tote"), extra=()) -> Slot:
    return _slot(types, (CANTA,), not_types=NOT_CANTA + tuple(extra))


def _renk_slotlari() -> tuple[Slot, ...]:
    return (
        _slot(T_UST, C_UST),
        _slot(T_ALT, C_ALT),
        _slot(T_DIS, C_DIS),
        _slot(T_ELBISE, C_ELBISE),
        _slot(T_AYAKKABI, (AYAKKABI,)),
        _canta(),
        _slot(T_AKSESUAR, (AKSESUAR,)),
    )


def _soguk_slotlari() -> tuple[Slot, ...]:
    return (
        _slot(T_DIS, C_DIS),
        _slot(("kazak", "hirka", "triko", "suveter"), C_UST),
        _slot(("tayt", "iclik"), C_ALT),
        _slot(T_BOT, (AYAKKABI,)),
        _slot(("atki", "sal", "bere", "eldiven", "boyunluk"), (AKSESUAR,)),
    )


def _yazlik_slotlari() -> tuple[Slot, ...]:
    return (
        _slot(("mayo", "bikini", "deniz sortu", "pareo"), C_PLAJ, not_types=NOT_PLAJ),
        _slot(T_ELBISE, C_ELBISE, not_types=NOT_PLAJ),
        _slot(("sort", "pantolon", "etek"), C_ALT),
        _slot(("tisort", "gomlek", "bluz", "atlet", "polo yaka"), C_UST),
        _slot(("sandalet", "terlik"), (AYAKKABI,), not_types=NOT_PLAJ),
        _slot(("sapka", "hasir sapka"), (AKSESUAR,)),
        _slot(("canta", "tote"), (CANTA,), not_types=NOT_CANTA),
    )


_P = Profile

PROFILES: tuple[Profile, ...] = (
    # --- Guzellik --------------------------------------------------------
    _P(
        "kuru-ciltlere-son",
        core=(
            "nemlendirici",
            "hyaluron*",
            "seramid*",
            "ceramide*",
            "bariyer*",
            "barrier",
            "kuru cilt",
            "hidrasyon",
            "hydrat*",
            "hydro*",
            "moisturi*",
            "nem verici",
        ),
        boost=("krem", "cream", "serum", "ampul", "ampoule", "panthenol", "squalane", "cica"),
        exclude=BEAUTY_NOISE + ("temizle", "cleanser", "kopuk", "foam", "dudak", "maske"),
        categories=SKIN,
        slots=_skin(),
        category_share=1.0,
    ),
    _P(
        "cam-gibi-bir-cilt",
        core=(
            "hyaluron*",
            "glow",
            "glass skin",
            "ampul",
            "ampoule",
            "essence",
            "toner",
            "tonik",
            "snail",
            "aqua",
            "dewy",
        ),
        boost=("serum", "nemlendirici", "cilt", "krem", "cream", "niacinamide"),
        exclude=BEAUTY_NOISE
        + (
            "temizle",
            "cleanser",
            "kopuk",
            "foam",
            "ruj",
            "allik",
            "fondoten",
            "maskara",
            "pudra",
            "tint",
            "fircasi",
            "gunes",
            "bronzer",
            "bb krem",
            "kapatici",
            "vucut",
            "body",
        ),
        categories=SKIN,
        slots=_skin(),
        category_share=1.0,
    ),
    _P(
        "cildi-isil-isil-yapanlar",
        core=(
            "aydinlat*",
            "brighten*",
            "bright",
            "vitamin c",
            "c vitamini",
            "glutathione",
            "niacinamide",
            "niasinamid*",
            "parlat*",
            "isilti*",
            "radiance",
            "ton esitle*",
            "tone up",
        ),
        boost=("serum", "krem", "cream", "ampul", "ampoule", "maske"),
        exclude=BEAUTY_NOISE
        + (
            "temizle",
            "cleanser",
            "kopuk",
            "foam",
            "ruj",
            "fondoten",
            "maskara",
            "fircasi",
            "dudak",
            "gunes kremi",
            "spf",
            "allik",
            "blusher",
            "intimate",
            "intim",
        ),
        categories=SKIN,
        slots=(*_skin(), _slot(("highlighter", "aydinlatan serum kapatici"), (MAKEUP,))),
        category_share=1.0,
    ),
    _P(
        "sivilceye-karsi-favoriler",
        core=(
            "akne*",
            "acne",
            "sivilce*",
            "azela*",
            "salisilik",
            "salicylic",
            "bha",
            "cay agaci",
            "tea tree",
            "sebum",
            "keracnyl",
            "yagli ve",
        ),
        boost=("serum", "jel", "gel", "krem", "tonik", "temizle", "cleanser", "kopuk"),
        exclude=tuple(t for t in BEAUTY_NOISE if t != "banyo") + ("ruj", "fondoten", "maskara"),
        categories=SKIN,
        slots=_skin(),
        category_share=1.0,
    ),
    _P(
        "gozenek-gorunumune-karsi",
        core=("gozenek*", "pore*", "poreshot", "sebum"),
        boost=("bha", "tonik", "toner", "maske", "serum", "niacinamide", "temizle", "kopuk"),
        exclude=BEAUTY_NOISE + ("ruj", "maskara", "fondoten"),
        categories=SKIN,
        slots=_skin(),
        category_share=1.0,
    ),
    _P(
        "gunes-lekelerine-karsi",
        core=(
            "leke*",
            "dark spot",
            "melazero",
            "pigment*",
            "traneksamik",
            "tranexamic",
            "ton esitle*",
            "spf*",
            "gunes kremi",
            "sunscreen",
            "sun cream",
            "sun stick",
            "sun essence",
            "gunes koruy*",
        ),
        boost=("serum", "krem", "cream", "vitamin c", "niacinamide", "aydinlat"),
        exclude=BEAUTY_NOISE
        + ("fondoten", "ruj", "allik", "pudra", "tint", "after sun", "sonrasi", "dudak"),
        categories=SKIN,
        slots=(*_skin(), _slot(("bb krem", "cc krem"), (MAKEUP,))),
        category_share=1.0,
    ),
    _P(
        "makyajsiz-guzel-gorun",
        core=(
            "tint",
            "tinted",
            "bb krem",
            "cc krem",
            "tone up",
            "serum fondoten",
            "skin tint",
            "hafif kapatici",
            "isiltili",
        ),
        boost=("glow", "nemlendirici", "spf", "krem", "allik", "blush", "hafif", "dewy", "natural"),
        exclude=BEAUTY_NOISE
        + (
            "ruj",
            "maskara",
            "eyeliner",
            "oje",
            "maske",
            "temizle",
            "kas ",
            "brow",
            "eyebrow",
            "mask$",
        ),
        categories=SKIN,
        min_score=3.0,
        slots=(
            _slot(
                (
                    "tint",
                    "tinted",
                    "bb krem",
                    "cc krem",
                    "tone up",
                    "fondoten",
                    "kapatici",
                    "allik",
                    "blush",
                ),
                (MAKEUP, SKINCARE),
            ),
        ),
    ),
    _P(
        "5-dakikada-hazir",
        boost=("mat", "tint", "uzun sureli", "kalici", "hizli"),
        exclude=BEAUTY_NOISE + ("temizle", "makyaj temizle", "peeling", "fircasi"),
        categories=SKIN,
        slots=(
            _slot(T_MAKYAJ, (MAKEUP,), not_types=("sprey", "spreyi", "firca", "vucut")),
            _slot(("bb krem", "cc krem", "tinted"), (SKINCARE,)),
        ),
    ),
    _P(
        "cantadan-eksik-olmayanlar",
        core=(
            "lipbalm",
            "lip balm",
            "dudak balm",
            "dudak kremi",
            "dudak nem*",
            "el kremi",
            "hand cream",
            "sun stick",
            "gunes stick",
            "sunscreen stick",
            "seyahat boy",
        ),
        boost=("nemlendirici", "spf", "krem", "balm", "tint"),
        exclude=tuple(t for t in BEAUTY_NOISE if t not in ("deodorant", "roll-on"))
        + ("deodorant", "antiperspirant", "roll-on", "sampuan", "parfum", "edp", "edt"),
        categories=SKIN,
        slots=(
            _slot(
                (
                    "lipbalm",
                    "lip balm",
                    "dudak balm",
                    "dudak kremi",
                    "dudak nemlendirici",
                    "el kremi",
                    "hand cream",
                    "stick",
                    "krem",
                    "cream",
                    "serum",
                    "tonik",
                    "temizleyici",
                ),
                (SKINCARE, MAKEUP),
                not_types=("fondoten", "spreyi"),
            ),
        ),
    ),
    _P(
        "uygun-fiyatli-guzellik-favorileri",
        boost=("nemlendirici", "cilt", "hyaluron", "niacinamide", "mat"),
        exclude=BEAUTY_NOISE + ("sonrasi",),
        categories=SKIN,
        price_max=30000,
        min_score=3.0,
        slots=(_slot((*T_BAKIM, *T_MAKYAJ), (SKINCARE, MAKEUP), not_types=("spreyi", "firca")),),
    ),
    _P(
        "pahali-gorunup-ucuz-olanlar",
        note="'Pahali gorunme' ve 'dupe' iliskisi icin katalogda dogrulanabilir sinyal yok "
        "(referans urun cifti/benzerlik kenari yok); bos birakildi.",
    ),
    # --- Moda: sezonluk --------------------------------------------------
    _P(
        "sonbahara-hazir-misin",
        boost=("kalin", "uzun kollu", "yun", "deri", "oversize", "bordo", "haki", "kahve"),
        exclude=(
            "yazlik",
            "sort$",
            "bikini",
            "mayo",
            "plaj",
            "sandalet",
            "terlik",
            "keten",
            "polo",
        ),
        categories=MODA,
        slots=(
            _slot(T_DIS, C_DIS),
            _slot(("kazak", "hirka", "triko", "suveter"), C_UST),
            _slot((*T_BOT, "loafer", "oxford"), (AYAKKABI,)),
            _slot(
                ("kazak elbise", "triko elbise", "triko etek", "suet etek", "kadife etek"),
                (*C_ELBISE, *C_ALT),
            ),
        ),
    ),
    _P(
        "yagmurlu-gunler-icin",
        core=(
            "yagmurluk",
            "trenc",
            "trenckot",
            "trench",
            "semsiye",
            "su gecirmez",
            "suya dayanikli",
            "water resistant",
            "waterproof",
            "yagmur",
        ),
        boost=("kapusonlu", "uzun", "mont", "ceket", "bot$"),
        categories=MODA,
        slots=(
            _slot(T_DIS, C_DIS),
            _slot(T_BOT, (AYAKKABI,)),
            _slot(
                ("semsiye",),
                ("moda",),
                uncategorized=True,
                not_types=("plaj", "bahce", "balkon", "cadir"),
            ),
            _canta(),
        ),
    ),
    _P(
        "kazak-mevsimi-basladi",
        boost=("oversize", "yun", "bol", "boyun", "fitilli", "kalin"),
        exclude=("sweatshirt", "tisort", "elbise", "canta", "cuzdan"),
        categories=MODA,
        slots=(_slot(("kazak", "hirka", "triko", "suveter", "balikci yaka"), C_UST),),
        category_share=1.0,
    ),
    _P(
        "havalar-sogurken",
        core=(
            "mont",
            "kaban",
            "sisme",
            "kapitone",
            "parka",
            "polar",
            "polarli",
            "yun",
            "yunlu",
            "shearling",
            "kurk",
            "kurklu",
            "pelus",
            "peluslu",
            "bere",
            "atki",
            "eldiven",
            "termal",
            "kislik",
        ),
        boost=("kalin", "kapusonlu", "astarli", "kazak", "triko"),
        exclude=("yazlik", "sort$", "bikini", "mayo", "plaj", "keten", "sandalet", "terlik"),
        categories=MODA,
        slots=_soguk_slotlari(),
    ),
    _P(
        "kis-gelmeden-al",
        core=(
            "mont",
            "kaban",
            "parka",
            "bere",
            "atki",
            "eldiven",
            "kurk",
            "kurklu",
            "pelus",
            "peluslu",
            "kapitone",
            "bot",
            "cizme",
            "sisme",
            "kislik",
            "yunlu",
            "termal",
            "polarli",
        ),
        boost=("kalin", "astarli", "kapusonlu", "deri", "kalin tabanli"),
        exclude=(
            "yazlik",
            "sort$",
            "bikini",
            "mayo",
            "plaj",
            "keten",
            "sandalet",
            "terlik",
            "polo",
        ),
        categories=MODA,
        slots=_soguk_slotlari(),
    ),
    _P(
        "bu-sonbaharin-renkleri",
        core=(
            "bordo",
            "burgundy",
            "merlot",
            "marsala",
            "bordeaux",
            "haki",
            "camel",
            "kahverengi",
            "kahve$",
            "taba$",
            "hardal",
            "zeytin yesil",
            "terracotta",
            "kiremit",
            "vizon",
        ),
        boost=("kazak", "triko", "ceket", "mont", "canta", "bot$", "pantolon", "etek", "elbise"),
        categories=MODA,
        slots=_renk_slotlari(),
    ),
    _P(
        "kahve-tonlari",
        core=("kahverengi", "kahve$", "camel", "taba$", "vizon", "cikolata", "mocha", "kum rengi"),
        boost=("deri", "suet", "kazak", "triko", "canta", "bot$", "pantolon", "ceket"),
        categories=MODA,
        slots=_renk_slotlari(),
    ),
    _P(
        "bordo-geri-dondu",
        core=("bordo", "burgundy", "merlot", "marsala", "bordeaux", "visne"),
        boost=("canta", "bot$", "ceket", "kazak", "triko", "pantolon", "elbise", "etek", "suet"),
        categories=MODA,
        slots=_renk_slotlari(),
    ),
    # --- Moda: temel parcalar -------------------------------------------
    _P(
        "kot-her-yerde",
        core=("kot$", "denim", "jean$", "jeans"),
        boost=("pantolon", "ceket", "etek", "gomlek", "yuksek bel", "straight"),
        exclude=("canta", "cuzdan"),
        categories=MODA,
        slots=(
            _slot((*T_ALT, "kot"), C_ALT),
            _slot(T_DIS, C_DIS),
            _slot(T_UST, C_UST),
            _slot(T_ELBISE, C_ELBISE),
        ),
    ),
    _P(
        "babetler-geri-dondu",
        categories=MODA,
        slots=(_slot(("babet", "balerin", "ballet flat"), (AYAKKABI,)),),
        category_share=1.0,
    ),
    _P(
        "bol-paca-sezonu",
        core=("bol paca", "genis paca", "wide leg", "palazzo", "parasut", "bol kesim", "paca bol"),
        boost=("pantolon", "kot", "yuksek bel", "kumas"),
        categories=MODA,
        slots=(_slot((*T_ALT, "palazzo"), C_ALT),),
        category_share=1.0,
    ),
    _P(
        "bir-dolap-onlarca-kombin",
        core=("basic", "duz renk", "bodysuit", "straight"),
        boost=("tisort", "pantolon", "gomlek", "kazak", "triko", "pamuk", "bisiklet yaka"),
        exclude=("bikini", "mayo", "plaj"),
        categories=MODA,
        min_score=4.0,
        slots=(_slot(T_UST, C_UST), _slot(T_ALT, C_ALT)),
    ),
    _P(
        "az-parcayla-cok-kombin",
        boost=("siyah", "bej", "krem", "beyaz", "lacivert", "gri", "basic"),
        exclude=("bikini", "mayo", "plaj", "sweatshirt"),
        categories=MODA,
        min_score=4.0,
        slots=(
            _slot(("blazer", "trenc", "trenckot", "gomlek", "triko", "bodysuit"), C_DIS),
            _slot(("kumas pantolon", "klasik pantolon"), C_ALT),
        ),
    ),
    _P(
        "her-gun-giyilecekler",
        boost=("basic", "bisiklet yaka", "pamuk", "rahat", "regular fit", "esnek", "oversize"),
        exclude=("bikini", "mayo", "plaj", "abiye"),
        categories=MODA,
        min_score=4.0,
        slots=(
            _slot(("tisort", "t-shirt", "tshirt", "sweatshirt"), C_UST),
            _slot(("jean", "jeans", "kot pantolon", "denim pantolon"), C_ALT),
            _slot(("sneaker",), (AYAKKABI,)),
        ),
    ),
    _P(
        "dolabin-kurtaricilari",
        boost=("siyah", "bej", "lacivert", "klasik", "deri", "krem"),
        exclude=("bikini", "mayo", "plaj"),
        categories=MODA,
        min_score=4.0,
        slots=(
            _slot(("trenc", "trenckot", "blazer", "kot ceket", "gomlek"), C_DIS),
            _slot(("loafer",), (AYAKKABI,)),
        ),
    ),
    _P(
        "kampus-kombinleri",
        boost=("basic", "pamuk", "rahat", "regular fit", "unisex"),
        exclude=("bikini", "mayo", "plaj", "abiye", "topuklu"),
        categories=MODA,
        min_score=3.0,
        slots=(
            _slot(("sweatshirt", "hoodie", "tisort", "t-shirt", "kazak", "hirka"), C_UST),
            _slot(
                (
                    "jean",
                    "jeans",
                    "kot pantolon",
                    "denim pantolon",
                    "cargo pantolon",
                    "kargo pantolon",
                ),
                C_ALT,
            ),
            _slot(T_SNEAKER, (AYAKKABI,)),
            _canta(("sirt cantasi",)),
        ),
    ),
    # --- Moda: is ve davet ------------------------------------------------
    _P(
        "ise-donus-kombinleri",
        boost=("siyah", "lacivert", "deri", "krem", "bej"),
        exclude=DRESSY_NOISE + OUTDOOR_BAG,
        categories=MODA,
        min_score=3.0,
        slots=(
            _slot(("gomlek", "blazer"), C_DIS),
            _slot(
                (
                    "kumas pantolon",
                    "klasik pantolon",
                    "kalem etek",
                    "klasik mini etek",
                    "klasik etek",
                ),
                C_ALT,
            ),
            _slot(
                ("loafer", "oxford", "topuklu", "pump", "stiletto"),
                (AYAKKABI,),
                not_types=NOT_DAVET_AYAKKABI,
            ),
            _canta(("omuz cantasi", "el cantasi", "askili canta", "evrak cantasi")),
        ),
    ),
    _P(
        "ofisten-aksam-yemegine",
        boost=("siyah", "midi", "saten", "deri", "kare"),
        exclude=DRESSY_NOISE + ("erkek",) + OUTDOOR_BAG,
        categories=MODA,
        min_score=3.0,
        slots=(
            _slot(T_ELBISE, C_ELBISE),
            _slot(T_TOPUKLU, (AYAKKABI,), not_types=NOT_DAVET_AYAKKABI),
            _slot(("saten etek",), C_ALT),
            _slot(("blazer",), C_DIS),
            _canta(("clutch", "omuz cantasi", "portfoy canta", "askili canta", "baguette canta")),
        ),
    ),
    _P(
        "dugun-sezonu",
        core=("abiye", "saten", "topuklu", "stiletto", "pump", "clutch", "davet", "payet", "tul"),
        boost=("elbise", "ince topuklu", "midi", "uzun"),
        exclude=DRESSY_NOISE + ("erkek",) + CASUAL_DRESS,
        categories=MODA,
        slots=(
            _slot(T_ELBISE, C_ELBISE),
            _slot(T_TOPUKLU, (AYAKKABI,), not_types=NOT_DAVET_AYAKKABI),
            _canta(("clutch", "portfoy canta")),
        ),
    ),
    _P(
        "nisan-ve-davet-elbiseleri",
        core=(
            "abiye",
            "davet",
            "nisan",
            "kokteyl",
            "gece",
            "saten",
            "payet",
            "tul",
            "sifon",
            "simli",
            "tasli",
        ),
        boost=("elbise", "saten", "drape", "yirtmac"),
        exclude=DRESSY_NOISE + ("erkek",) + ("tisort elbise", "sweat") + CASUAL_DRESS,
        categories=MODA,
        slots=(_slot(T_ELBISE, C_ELBISE),),
        category_share=1.0,
    ),
    _P(
        "mezuniyet-icin-ne-giyilir",
        core=(
            "mezuniyet",
            "abiye",
            "saten",
            "pump",
            "stiletto",
            "topuklu",
            "midi elbise",
            "kokteyl",
        ),
        boost=("elbise", "mini elbise", "topuklu", "siyah", "krem"),
        exclude=DRESSY_NOISE + ("erkek",) + CASUAL_DRESS,
        categories=MODA,
        slots=(
            _slot(T_ELBISE, C_ELBISE),
            _slot(T_TOPUKLU, (AYAKKABI,), not_types=NOT_DAVET_AYAKKABI),
        ),
    ),
    _P(
        "bayramlik-bakmaya-baslayanlara",
        core=(
            "abiye",
            "saten",
            "midi elbise",
            "uzun elbise",
            "takim",
            "klasik",
            "loafer",
            "oxford",
            "topuklu",
            "stiletto",
            "pump",
        ),
        boost=("siyah", "lacivert", "krem", "deri"),
        exclude=DRESSY_NOISE,
        categories=MODA,
        slots=(
            _slot((*T_ELBISE, "takim elbise"), C_ELBISE),
            _slot(
                (*T_TOPUKLU, "loafer", "oxford", "klasik ayakkabi"),
                (AYAKKABI,),
                not_types=NOT_DAVET_AYAKKABI,
            ),
            _slot(("klasik gomlek",), C_UST),
        ),
    ),
    # --- Moda: tatil ----------------------------------------------------
    _P(
        "tatile-cikmadan-once",
        core=(
            "sort",
            "mayo",
            "bikini",
            "keten",
            "sapka",
            "plaj",
            "sandalet",
            "terlik",
            "polo yaka",
            "uv korumali",
            "valiz",
            "bavul",
            "seyahat",
            "yazlik",
            "gunes gozlugu",
        ),
        boost=("hafif", "pamuk", "esnek", "yazlik"),
        categories=MODA,
        min_score=3.0,
        slots=(
            *_yazlik_slotlari(),
            _slot(("valiz", "bavul", "seyahat cantasi"), (CANTA,), not_types=NOT_CANTA),
            _slot(("gunes gozlugu",), (AKSESUAR,)),
        ),
    ),
    _P(
        "ege-yazi",
        core=(
            "keten",
            "yazlik",
            "hasir",
            "sile bezi",
            "muslin",
            "vual",
            "mayo",
            "bikini",
            "sandalet",
            "terlik",
            "sort",
            "sapka",
            "pamuk elbise",
            "plaj",
        ),
        boost=("hafif", "pamuk", "bol", "rahat"),
        categories=MODA,
        slots=_yazlik_slotlari(),
    ),
    _P(
        "sahile-giderken",
        # Yalniz plaj parcalari: mayo yoksa sehir giyimiyle doldurulmaz.
        boost=("plaj", "hasir", "uv korumali", "polarize", "hizli kuruyan"),
        categories=MODA,
        exclude=HOME_NOISE + ("topuklu", "dolgu", "bebek bezi"),
        slots=(
            _slot(("mayo", "bikini", "deniz sortu", "pareo"), C_PLAJ, not_types=NOT_PLAJ),
            _slot(("plaj elbisesi",), C_ELBISE, not_types=NOT_PLAJ),
            _slot(("sandalet", "terlik"), (AYAKKABI,), not_types=NOT_PLAJ),
            _slot(("hasir sapka", "plaj sapkasi"), (AKSESUAR,)),
            _slot(("plaj cantasi", "hasir canta"), (CANTA,), not_types=NOT_CANTA),
            _slot(("gunes gozlugu",), (AKSESUAR,)),
        ),
    ),
    _P(
        "hafta-sonu-kacamagi",
        boost=("seyahat", "hafif", "rahat", "spor", "gunluk"),
        categories=MODA,
        slots=(
            _canta(
                (
                    "seyahat cantasi",
                    "duffel",
                    "spor cantasi",
                    "sirt cantasi",
                    "bel cantasi",
                    "crossbody",
                    "capraz canta",
                    "hasir canta",
                    "omuz cantasi",
                    "askili canta",
                    "valiz",
                )
            ),
            _slot(("sweatshirt", "esofman alti"), C_UST + C_ALT),
            _slot(("sneaker", "spor ayakkabi"), (AYAKKABI, "spor-outdoor")),
            _slot(("gunes gozlugu",), (AKSESUAR,)),
        ),
    ),
    # --- Ogrenci ----------------------------------------------------------
    _P(
        "okula-donus-listesi",
        boost=("hafif", "su gecirmez", "kapasite", "kilifi"),
        exclude=("bebek", "yemek termosu", "test"),
        categories=MODA + ("elektronik",),
        slots=(
            _slot(
                (
                    "sirt cantasi",
                    "okul cantasi",
                    "backpack",
                    "laptop cantasi",
                    "laptop case",
                    "laptop kilifi",
                    "tote",
                ),
                (CANTA, "elektronik/bilgisayar/aksesuar"),
                not_types=NOT_CANTA,
            ),
            _slot(
                ("matara", "termos"),
                (f"{MUTFAK}/termos-matara",),
                uncategorized=True,
                not_types=("yemek", "canta"),
            ),
            _slot(
                ("defter", "kalemlik", "kalem kutusu"), ("kitap-muzik-hobi",), uncategorized=True
            ),
        ),
    ),
    _P(
        "universiteye-baslayanlar-icin",
        boost=("sweatshirt", "sneaker", "hafif", "unisex"),
        exclude=("bebek", "yemek termosu", "test"),
        categories=MODA + ("elektronik",),
        slots=(
            _slot(
                ("sirt cantasi", "backpack", "laptop cantasi", "laptop case", "laptop kilifi"),
                (CANTA, "elektronik/bilgisayar/aksesuar"),
                not_types=NOT_CANTA,
            ),
            _slot(
                ("termos", "mug"),
                (f"{MUTFAK}/termos-matara", f"{MUTFAK}/sofra"),
                uncategorized=True,
                not_types=("yemek", "canta"),
            ),
        ),
    ),
    _P(
        "kyk-odasinin-olmazsa-olmazlari",
        boost=("pamuk", "tekli", "tek kisilik", "masa", "duzenleyici"),
        exclude=HOME_NOISE + ("havuz", "plaj", "hali", "komodin", "sarkit", "lambader", "divan"),
        categories=EV,
        # Yurt odasi butcesi: pahali mobilya (komodin, calisma masasi) bu trendin konusu degil.
        price_max=500_000,
        slots=(
            _slot(
                (
                    "nevresim",
                    "yorgan",
                    "pike",
                    "battaniye",
                    "carsaf",
                    "yastik",
                    "havlu",
                    "bornoz",
                    "uyku seti",
                ),
                (TEKSTIL,),
                not_types=NOT_TEKSTIL,
            ),
            _slot(("masa lambasi",), (AYDINLATMA,), uncategorized=True),
            _slot(("calisma masasi",), (MOBILYA,)),
            _slot(
                ("organizer", "duzenleyici", "saklama kutusu", "askilik"),
                (DUZEN, MOBILYA, f"{MUTFAK}/saklama"),
                not_types=("temizlik havlusu",),
            ),
        ),
    ),
    _P(
        "ogrenci-evi-kurtaricilari",
        boost=("pratik", "katlanir", "pamuk", "kompakt"),
        exclude=HOME_NOISE,
        categories=EV,
        price_max=500_000,
        min_score=3.0,
        slots=(
            _slot(("nevresim", "battaniye", "havlu", "paspas"), (TEKSTIL,), not_types=NOT_TEKSTIL),
            _slot(
                (
                    "organizer",
                    "duzenleyici",
                    "askilik",
                    "cop kovasi",
                    "cop kutusu",
                    "camasir sepeti",
                    "camasir askiligi",
                    "saklama kutusu",
                ),
                (DUZEN, f"{MUTFAK}/saklama"),
            ),
            _slot(
                ("paspas", "mop", "supurge", "faras"),
                (DUZEN, "ev-yasam/ev-aletleri/supurge"),
                not_types=("yedek", "aparati", "mop pad", "bezleri", "robot"),
            ),
        ),
    ),
    _P(
        "evi-daha-pahali-gosteren-seyler",
        # Malzeme ifadesi kabul kosulu DEGIL, siralama avantajidir; tur listesi temayi belirler.
        boost=(
            "kadife",
            "keten",
            "el dokuma",
            "jut",
            "sisal",
            "ahsap",
            "boucle",
            "fitilli",
            "rattan",
            "bambu",
            "hasir",
            "mermer",
            "seramik",
            "dogal",
            "doku",
            "dekoratif",
        ),  # fmt: skip
        exclude=HOME_NOISE
        + (
            "robot",
            "supurge",
            "bisiklet",
            "kafes",
            "buyutecli",
            "makyaj",
            "vantuzlu",
            "halkasi",
            "tealight",
            "kaydirmaz*",
            "yikama",
            "firca",
            "bezi",
            "saksi",
            "banyo dolabi",
            "telefon",
            "sacakli",
            "enstruman",
            "cura",
            "uyku seti",
        ),  # fmt: skip
        categories=EV,
        # Fiyat tavani (10.000 TL) temel ev fikri icindir, kalite olcutu degildir.
        price_max=1_000_000,
        slots=(
            _slot(
                (
                    "hali",
                    "kilim",
                    "perde",
                    "kirlent",
                    "yastik kilifi",
                    "battaniye",
                    "minder",
                    "masa ortusu",
                ),
                (TEKSTIL, DEKOR),
                not_types=NOT_TEKSTIL,
            ),
            _slot(("avize", "lambader", "abajur", "masa lambasi", "sarkit"), (AYDINLATMA,)),
            _slot(("vazo", "ayna", "tablo", "mumluk"), (DEKOR,)),
        ),
    ),
    _P(
        "kucuk-eve-buyuk-fikirler",
        core=(
            "organizer",
            "katlanir",
            "katlanabilir",
            "katlan*",
            "istif*",
            "raf",
            "kompakt",
            "portmanto",
            "askilik",
            "yer tasarruf*",
        ),
        boost=("tekli", "modul", "pratik", "yer tasarruf"),
        exclude=HOME_NOISE,
        categories=EV,
        min_score=3.0,
        slots=(
            _slot(
                (
                    "organizer",
                    "duzenleyici",
                    "saklama kutusu",
                    "hurc",
                    "raf",
                    "portmanto",
                    "askilik",
                    "ayakkabilik",
                ),
                (DUZEN, MOBILYA, f"{MUTFAK}/saklama", "ev-yasam/banyo"),
            ),
            _slot(
                ("masa", "sandalye", "tabure", "puf", "sehpa", "kitaplik", "koltuk", "yatak"),
                (MOBILYA,),
            ),
        ),
    ),
    _P(
        "yeni-eve-cikanlar-icin",
        boost=("takim", "pamuk", "set", "pratik"),
        exclude=HOME_NOISE,
        categories=EV,
        # Uc fiyat (300.000 TL halı) 'temel ev' / 'uygun görünen' fikrine aykırı: tavan 10.000 TL.
        price_max=1_000_000,
        min_score=3.0,
        slots=(
            _slot(
                ("hali", "nevresim", "havlu", "battaniye", "yastik", "perde", "paspas"),
                (TEKSTIL,),
                not_types=NOT_TEKSTIL,
            ),
            _slot(("lamba", "lambasi", "avize", "lambader", "abajur"), (AYDINLATMA,)),
            _slot(
                ("cop kovasi", "cop kutusu", "organizer", "saklama kutusu"),
                (DUZEN, f"{MUTFAK}/saklama"),
            ),
            _slot(
                ("paspas", "mop", "supurge"),
                (DUZEN, "ev-yasam/ev-aletleri/supurge"),
                not_types=("yedek", "aparati", "mop pad", "bezleri", "robot"),
            ),
        ),
    ),
    _P(
        "kahve-kosesi-kuruyoruz",
        boost=("seramik", "porselen", "paslanmaz", "cam"),
        exclude=HOME_NOISE
        + (
            "termos",
            "tumbler",
            "transit",
            "fliptop",
            "quencher",
            "mug$",
            "yemek termosu",
            "cold mug",
        ),
        slots=(
            _slot(
                (
                    "kahve makinesi",
                    "espresso makinesi",
                    "french press",
                    "moka pot",
                    "cezve",
                    "sut kopurtucu",
                    "kahve degirmeni",
                    "kahve ogutucu",
                    "v60",
                    "chemex",
                    "aeropress",
                ),
                (MUTFAK, "ev-yasam/ev-aletleri"),
                uncategorized=True,
                not_types=("temizle*", "kirec", "yedek", "asus", "bilgisayar"),
            ),
            _slot(
                (
                    "filtre kahve",
                    "cekirdek kahve",
                    "ogutulmus kahve",
                    "yoresel kahve",
                    "turk kahvesi",
                ),
                ("supermarket",),
                uncategorized=True,
                not_types=("makinesi", "fincan", "filtre kagidi"),
            ),
            _slot(("kahve fincani", "fincan takimi"), (MUTFAK,), uncategorized=True),
            _slot(
                ("fincan", "kupa", "mug"),
                (f"{MUTFAK}/sofra",),
                not_types=("dunya kupasi", "futbol"),
            ),
        ),
    ),
    _P(
        "masa-basinda-daha-keyifli",
        boost=("kablosuz", "wireless", "mekanik", "ergonomik", "rgb"),
        exclude=(
            "tus takimi",
            "keycap",
            "stabilizer",
            "switch",
            "skates",
            "lube",
            "kablo$",
            "pcb",
            "plate",
            "foam",
            "kilifi",
            "case$",
            "kit$",
            "tool",
            "puller",
            "tus",
            "kapak",
            "ayak",
            "grip",
            "skate",
            "bungee",
        ),
        categories=("elektronik", "ev-yasam"),
        slots=(
            _slot(
                ("klavye", "mouse", "mouse pad", "mousepad"),
                ("elektronik/bilgisayar/klavye-mouse", "elektronik/bilgisayar/aksesuar"),
                not_types=(
                    "intel",
                    "ryzen",
                    "rtx*",
                    "windows",
                    "w11*",
                    "freedos",
                    "notebook",
                    "laptop",
                    "dizustu",
                    "vivobook",
                    "monitor",
                    "mini pc",
                    "kasa",
                ),
            ),
            _slot(("masa lambasi", "calisma lambasi"), (AYDINLATMA,), uncategorized=True),
            _slot(
                ("laptop stand", "monitor stand", "monitor yukseltici", "laptop sehpasi"),
                ("elektronik", "ev-yasam"),
                uncategorized=True,
            ),
            _slot(
                ("calisma sandalyesi", "ofis sandalyesi", "oyuncu koltugu"),
                (MOBILYA,),
                uncategorized=True,
            ),
            _slot(("masaustu organizer", "masa ustu duzenleyici", "kalemlik"), ("ev-yasam",)),
        ),
    ),
    _P(
        "evde-sonbahar-havasi",
        boost=(
            "bordo",
            "kahve",
            "hardal",
            "camel",
            "terracotta",
            "kiremit",
            "haki",
            "zeytin",
            "turuncu",
            "bej",
            "kahverengi",
        ),
        exclude=HOME_NOISE,
        categories=EV,
        # Uc fiyat (300.000 TL halı) 'temel ev' / 'uygun görünen' fikrine aykırı: tavan 10.000 TL.
        price_max=1_000_000,
        min_boost=1,
        slots=(
            _slot(
                ("battaniye", "pike", "kilim", "hali", "minder", "yastik", "kirlent"),
                (TEKSTIL, DEKOR),
                not_types=NOT_TEKSTIL,
            ),
            _slot(("mum", "mumluk"), (DEKOR,)),
        ),
    ),
    # --- Kampanya / ortak: guvenilir sinyal yok -----------------------------
    _P(
        "11-11de-alinacaklar",
        note="Kampanya katilimi/indirim verisi katalogda yok; kampanya urunu uydurulmaz.",
    ),
    _P(
        "kasim-indirimlerinde-beklenenler",
        note="Gecmis kasim fiyat verisi/indirim sinyali yok; bos birakildi.",
    ),
    _P(
        "herkes-almadan-once",
        note="Populerlik/talep sinyali (tiklama, favori) yok; bu iddia dogrulanamaz.",
    ),
)

#: Her profilde gecerli: on siparis urunu "su an stokta" degildir; test kayitlari.
GLOBAL_EXCLUDE = ("on siparis", "test")
#: `spor-outdoor` altindaki termos/bardak, renk adlariyla (haki, camel) moda trendlerine girmesin.
DRINKWARE_NOISE = ("termos", "mug$", "bardak", "tumbler", "quencher", "bottle", "matara")
#: Cocuk urunu bu trendlerde anlamli (okul esyasi); digerlerinde yetiskin odagi.
_KIDS_OK = frozenset({"okula-donus-listesi", "universiteye-baslayanlar-icin"})


_BEAUTY_SLUG_CATEGORIES = (SKINCARE, MAKEUP)
#: Koleksiyonun amacina gore ek dislamalar.
#: Tur basina once ayrilan urun sayisi (`Profile.reserve`).
RESERVES = {"kahve-kosesi-kuruyoruz": 3, "evi-daha-pahali-gosteren-seyler": 1}
PURPOSE_EXCLUDE: dict[str, tuple[str, ...]] = {
    "hafta-sonu-kacamagi": ("mini", "kucuk", "cuzdan", "clutch", "portfoy", "baguette", "yas$"),
    "okula-donus-listesi": ("yayinlari", "akademi", "tyt", "ayt", "satranc"),
    "kucuk-eve-buyuk-fikirler": ("sezlong", "kamp", "bariyeri", "korkuluk*"),
}


def _finalize(profile: Profile) -> Profile:
    if not profile.slots:
        extra = GLOBAL_EXCLUDE
        return replace(profile, exclude=tuple(dict.fromkeys(profile.exclude + extra)))
    extra = GLOBAL_EXCLUDE + PARTS + PURPOSE_EXCLUDE.get(profile.slug, ())
    if "moda" in profile.categories and profile.slug not in _KIDS_OK:
        extra = extra + ("cocuk", "bebek", "ilk adim", "okul oncesi") + DRINKWARE_NOISE
    if any(set(slot.categories) & set(_BEAUTY_SLUG_CATEGORIES) for slot in profile.slots):
        extra = extra + BEAUTY_TOOLS
    slots = tuple(
        replace(
            slot,
            strong=tuple(
                phrase for phrase in STRONG if any(matches(t, phrase) for t in slot.types)
            ),
        )
        for slot in profile.slots
    )
    return replace(
        profile,
        exclude=tuple(dict.fromkeys(profile.exclude + extra)),
        slots=slots,
        limits=LIMITS.get(profile.slug, ()),
        floor=FLOORS.get(profile.slug, profile.floor),
        reserve=RESERVES.get(profile.slug, 0),
    )


PROFILES = tuple(_finalize(p) for p in PROFILES)
BY_SLUG: dict[str, Profile] = {p.slug: p for p in PROFILES}
