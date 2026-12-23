"""Model ve varyant kimligi: kaynak urunden kimlik ayirimi (karar 0297; SAF, veritabani yok).

Yeni resolver/matching sistemi DEGILDIR: mevcut yapi taslarini kullanir (`identity_policy`: GTIN
siniflandirma, MPN normalizasyonu, eksen adlari/`option_key`; `normalize`: surum/hacim/niteleyici;
`classify.brands`: baslik markasi ve uyumluluk; `attributes`: kategori farkindalikli ozellik
normalizasyonu). Burada yalniz bir kaynak urunun kimlik katmanlari AYRI tutulur ve her katmanin
kaniti ile belirsizligi saklanir:

- **Urun ailesi**: kaynagin `productGroupId`si yalniz ipucudur (`equality: "not_proven"`); ayni
  grup ayni urun demek DEGILDIR (farkli donanim/hacim ayni grupta olabilir).
- **Model kodu**: `productCode` otomatik MPN SAYILMAZ. Yalniz basliktaki kodla dogrulanirsa
  `candidate_title_confirmed`, aksi halde `source_only`/`junk`; hicbir durumda `verified` degildir.
- **Model surumu**: baslik niteleyicisi/surumu (`v2`, `pro`, `gen 3`).
- **Konfigurasyon**: kategoriye gore KIMLIK BELIRLEYEN eksenler (telefonda depolama/RAM,
  bilgisayarda
  islemci/RAM/depolama/ekran/ekran karti, parfumde hacim/konsantrasyon). Farkli deger = farkli urun.
- **Varyant eksenleri**: renk, beden vb. (kimligi belirlemez, varyanti ayirir) + her varyantin ham
  barkodu, dogrulanmis GTIN'i ve kaynak kodu.
- **Ana urun / uyumluluk**: "... icin / for X" cihazi urun degil uyumluluk hedefidir.
Dogrulanamayan hicbir kimlik tahmin edilmez: `uncertainties` listesine yazilir.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field

from attributes import normalize as attr_norm
from attributes.values import Failure, Value, ascii_fold, parse_number
from attributes.vocab import MapRow, VocabKey, load_map, load_vocab
from classify.brands import brand_key, find_title_brand
from resolve.identity_policy import classify_gtin, mpn_norm, normalize_options, option_key
from resolve.normalize import MODEL_QUALIFIERS, extract_version, title_tokens

RESOLVER_VERSION = 1

# Model kodu dayanagi
CODE_TITLE_CONFIRMED = "candidate_title_confirmed"  # `productCode` basliktaki kodla ortusuyor
CODE_SOURCE_ONLY = "source_only"  # kod var ama baslikta dogrulanamadi
CODE_JUNK = "junk"  # anlamsiz kod (cok kisa/yer tutucu)
CODE_TITLE_ONLY = "title_only"  # kod yalniz basliktan (kaynak kodu vermedi)
CODE_NUMERIC = "numeric_only"  # yalniz rakam: model kodu degil (sira no / barkod benzeri)

STATUS_RESOLVED = "resolved"  # kesin kimlik kaniti var (GTIN ya da dogrulanmis model kodu)
STATUS_PARTIAL = "partial"  # kimlik belirleyen eksen eksik ya da kod dogrulanamadi
STATUS_AMBIGUOUS = "ambiguous"  # celiski: ayni urunde birbiriyle uyumsuz kimlik kaniti

#: Kategori yolu (kaynak adi, ASCII katlanmis) -> kimlik belirleyen ozellik anahtarlari
#: (`attributes` sozlugundeki kanonik anahtarlar). En uzun on ek kazanir.
DEFINING_AXES: dict[str, tuple[str, ...]] = {
    "elektronik > telefon": ("storage_gb", "ram_gb"),
    "elektronik > bilgisayar grubu": (
        "cpu_family",
        "cpu_model",
        "ram_gb",
        "storage_gb",
        "gpu",
        "screen_size_inch",
    ),
    "kozmetik & kisisel bakim > parfum ve deodorant": ("volume_ml", "concentration"),
    "kozmetik & kisisel bakim": ("volume_ml",),
    "elektronik > beyaz esya & iklimlendirme": ("capacity_l",),
}

#: Kaynak `slicing` eksen adi -> (kanonik ozellik anahtari/varyant ekseni, birim ailesi|None).
SLICING_AXES: dict[str, tuple[str, str | None]] = {
    "dsmcolor": ("renk", None),
    "color": ("renk", None),
    "volume": ("volume_ml", "ml"),
    "internal_memory": ("storage_gb", "gb"),
    "ssd_capacity": ("storage_gb", "gb"),
    "ram_system_memory": ("ram_gb", "gb"),
    "screen_size": ("screen_size_inch", "inch"),
    "capacity": ("hdd_capacity", None),
}

_CONCENTRATION = (
    ("edp", re.compile(r"\b(?:edp|eau de parfum)\b")),
    ("edt", re.compile(r"\b(?:edt|eau de toilette)\b")),
    ("edc", re.compile(r"\b(?:edc|eau de cologne|kolonya)\b")),
    ("parfum", re.compile(r"\bparfum extrait|\bextrait de parfum|\bpure parfum")),
)
_CODE_TOKEN = re.compile(r"[A-Za-z0-9][A-Za-z0-9\-/._]{3,}")


@dataclass(frozen=True)
class VariantInput:
    item_number: str | None
    barcode_raw: str | None
    gtin: str | None  # kaynagin verdigi ve dogruladigi GTIN (bos olabilir)
    label: str | None


@dataclass(frozen=True)
class IdentityInput:
    source: str
    external_id: str
    title: str
    brand_name: str | None  # kanonik ya da temiz kaynak marka adi
    category_path: tuple[str, ...]
    product_code: str | None = None
    group_external_id: str | None = None
    slicing: Mapping[str, str] = field(default_factory=dict)
    variants: tuple[VariantInput, ...] = ()
    #: `attributes.normalize` ciktisi (kanonik anahtar -> deger); yoksa bos.
    attributes: Mapping[str, Value] = field(default_factory=dict)
    #: Kaynak ozellik satirlari (kimlik bilgisi tasiyan ham deger: orn. parfum "Tip" = EDP).
    raw_attributes: tuple[tuple[str, str], ...] = ()


@dataclass(frozen=True)
class SourceIdentity:
    source: str
    external_id: str
    status: str
    family: dict
    model_code: dict | None
    model_version: str | None
    configuration: dict[str, str]
    variant_axes: dict[str, list[str]]
    variants: list[dict]
    source_codes: dict
    gtins: list[str]
    compatibility: dict
    uncertainties: list[str]
    evidence: dict
    identity_key: str | None
    resolver_version: int = RESOLVER_VERSION


def _fold_path(path: Iterable[str]) -> str:
    return " > ".join(ascii_fold(p) for p in path)


def defining_axes_for(category_path: Iterable[str]) -> tuple[str, ...]:
    folded = _fold_path(category_path)
    best = ""
    for prefix in DEFINING_AXES:
        if (folded == prefix or folded.startswith(prefix + " > ")) and len(prefix) > len(best):
            best = prefix
    return DEFINING_AXES.get(best, ())


def concentration_of(title: str, raw_attributes: Iterable[tuple[str, str]] = ()) -> str | None:
    """Parfum konsantrasyonu (edp/edt/edc/parfum); celisen iki deger varsa None (belirsiz)."""
    found: set[str] = set()
    texts = [title, *(v for _k, v in raw_attributes)]
    for text in texts:
        folded = ascii_fold(text)
        for name, pattern in _CONCENTRATION:
            if pattern.search(folded):
                found.add(name)
    return next(iter(found)) if len(found) == 1 else None


def title_model_codes(title: str) -> list[str]:
    """Basliktaki model kodu adaylari: harf VE rakam iceren, en az 5 karakterli jetonlar."""
    codes: list[str] = []
    for token in _CODE_TOKEN.findall(title):
        norm = re.sub(r"[^A-Za-z0-9]", "", token).upper()
        if (
            len(norm) >= 5
            and re.search(r"[A-Z]", norm)
            and re.search(r"\d", norm)
            and not re.fullmatch(r"\d+(GB|TB|MB|ML|MAH|HZ|W|KG)", norm)
            and norm not in codes
        ):
            codes.append(norm)
    return codes


def _model_code(inp: IdentityInput) -> tuple[dict | None, list[str]]:
    in_title = title_model_codes(inp.title)
    evidence = list(in_title)
    code = mpn_norm(inp.product_code)
    title_alnum = re.sub(r"[^A-Z0-9]", "", ascii_fold(inp.title).upper())
    if code is None:
        if inp.product_code:
            return {"value": None, "raw": inp.product_code, "basis": CODE_JUNK}, evidence
        if len(in_title) == 1:
            return {"value": in_title[0], "raw": None, "basis": CODE_TITLE_ONLY}, evidence
        return None, evidence
    if code.isdigit():
        # "00001", "1252883", "1628628485839": sira numarasi/barkod benzeri; model kodu SAYILMAZ.
        return {"value": None, "raw": inp.product_code, "basis": CODE_NUMERIC}, evidence
    basis = CODE_TITLE_CONFIRMED if code in title_alnum and len(code) >= 4 else CODE_SOURCE_ONLY
    return {"value": code, "raw": inp.product_code, "basis": basis}, evidence


def _configuration(
    inp: IdentityInput, axes: tuple[str, ...], approximate: list[str]
) -> tuple[dict[str, str], list[str]]:
    """Kimlik belirleyen eksen -> normalize deger; bulunamayan eksenler ayrica doner.
    `approximate`: deger aralik/sinir/alternatif (kesin degil) olan eksenleri toplar."""
    values: dict[str, str] = {}
    # 1) Normalize ozellikler (kategori farkindalikli).
    for key in axes:
        v = inp.attributes.get(key)
        if v is not None:
            values[key] = _render(v)
            if v.number_max is not None or v.bound or v.alternatives:
                approximate.append(key)
    # 2) Kaynak `slicing` (ayni eksen daha once yoksa).
    for raw_name, raw_value in inp.slicing.items():
        mapped = SLICING_AXES.get(re.sub(r"[^a-z0-9]+", "_", ascii_fold(raw_name)).strip("_"))
        if not mapped or mapped[0] not in axes or mapped[0] in values:
            continue
        key, unit = mapped
        if unit is None:
            values[key] = ascii_fold(raw_value)
            continue
        parsed = parse_number(raw_value, unit)
        if isinstance(parsed, Value):
            values[key] = _render(parsed)
    if "concentration" in axes and "concentration" not in values:
        c = concentration_of(inp.title, inp.raw_attributes)
        if c:
            values["concentration"] = c
    if "volume_ml" in axes and "volume_ml" not in values:
        # Baslik hacmi yalniz yedek kanit (ayni birim ailesi).
        match = re.search(r"(\d+(?:[.,]\d+)?)\s*ml\b", ascii_fold(inp.title))
        if match:
            parsed = parse_number(match.group(0), "ml")
            if isinstance(parsed, Value):
                values["volume_ml"] = _render(parsed)
    missing = [k for k in axes if k not in values]
    return values, missing


def _render(v: Value) -> str:
    if v.alternatives:
        return "|".join(f"{n:g}" for n in v.alternatives) + (v.unit or "")
    if v.number is not None:
        text = f"{v.number:g}"
        if v.number_max is not None:
            text += f"-{v.number_max:g}"
        if v.bound:
            text += f"({v.bound})"
        return text + (v.unit or "")
    return v.text or ""


def _variants(inp: IdentityInput) -> tuple[list[dict], list[str]]:
    out: list[dict] = []
    seen: set[str] = set()
    uncertain: list[str] = []
    for v in inp.variants:
        info = classify_gtin(v.barcode_raw or v.gtin)
        out.append(
            {
                "item_number": v.item_number,
                "label": v.label,
                "barcode_raw": v.barcode_raw,
                "gtin": info.value,
                "gtin_status": info.status if (v.barcode_raw or v.gtin) else "absent",
                "package_level": info.package_level,
            }
        )
        if info.value:
            if info.value in seen:
                uncertain.append("duplicate_gtin_across_variants")
            seen.add(info.value)
    return out, sorted(set(uncertain))


def build_identity(inp: IdentityInput) -> SourceIdentity:
    uncertain: list[str] = []
    axes = defining_axes_for(inp.category_path)
    approximate: list[str] = []
    configuration, missing = _configuration(inp, axes, approximate)
    if not axes:
        uncertain.append("category_defining_axes_unknown")
    uncertain.extend(f"missing_axis:{m}" for m in missing)
    uncertain.extend(f"approximate_axis:{a}" for a in approximate)

    code, title_codes = _model_code(inp)
    if code is None or code["basis"] in (CODE_SOURCE_ONLY, CODE_JUNK, CODE_NUMERIC):
        uncertain.append("model_code_unconfirmed")
    variants, variant_uncertain = _variants(inp)
    uncertain.extend(variant_uncertain)
    gtins = sorted({v["gtin"] for v in variants if v["gtin"]})
    if not gtins:
        uncertain.append("no_valid_gtin")
    if any(v["package_level"] for v in variants):
        uncertain.append("package_level_gtin")

    # Varyant eksenleri: renk, beden vb. kimligi BELIRLEMEZ, varyanti ayirir.
    variant_axes: dict[str, list[str]] = {}
    options: dict[str, str] = {}
    for raw_name, raw_value in inp.slicing.items():
        mapped = SLICING_AXES.get(re.sub(r"[^a-z0-9]+", "_", ascii_fold(raw_name)).strip("_"))
        if mapped and mapped[0] == "renk":
            options["renk"] = raw_value
    if "renk" in options:
        variant_axes["renk"] = [normalize_options(options)["renk"]]
    labels = [v["label"] for v in variants if v["label"]]
    if labels:
        variant_axes["beden"] = [normalize_options({"beden": label})["beden"] for label in labels]
    if "renk" not in variant_axes and inp.attributes.get("color") is not None:
        variant_axes["renk"] = [_render(inp.attributes["color"])]

    compat = find_title_brand(inp.title, accessory=ascii_fold(inp.category_path[0]) == "aksesuar")
    compatibility = {"devices": list(compat.compatible), "main_product": not compat.compatible}
    if compat.compatible:
        uncertain.append("compatibility_target_in_title")

    version = extract_version(inp.title)
    words = sorted(title_tokens(inp.title, inp.brand_name) & MODEL_QUALIFIERS)
    qualifier = "+".join([*words, *([version] if version else [])]) or None
    family = {
        "source_group_id": inp.group_external_id,
        "equality": "not_proven",  # productGroupId ayni urun demek DEGILDIR
        "brand_key": brand_key(inp.brand_name) if inp.brand_name else None,
    }
    gtin_ok = bool(gtins)
    code_ok = code is not None and code["basis"] == CODE_TITLE_CONFIRMED
    status = STATUS_RESOLVED if (gtin_ok or code_ok) and not missing and axes else STATUS_PARTIAL
    # Celiski: birden cok farkli GTIN ayni beden/etikete duserse ya da ayni GTIN farkli etiketlere.
    by_gtin: dict[str, set[str | None]] = {}
    for v in variants:
        if v["gtin"]:
            by_gtin.setdefault(v["gtin"], set()).add(v["label"])
    if any(len(labels_) > 1 for labels_ in by_gtin.values()):
        status = STATUS_AMBIGUOUS
        uncertain.append("same_gtin_different_variants")

    key = None
    if code is not None and code["value"] and inp.brand_name:
        cfg = ";".join(f"{k}={configuration[k]}" for k in sorted(configuration))
        key = f"{brand_key(inp.brand_name)}|{code['value'].lower()}|{version or ''}|{cfg}"
    return SourceIdentity(
        source=inp.source,
        external_id=inp.external_id,
        status=status,
        family=family,
        model_code=code,
        model_version=qualifier,
        configuration=configuration,
        variant_axes=variant_axes,
        variants=variants,
        source_codes={
            "product_code": inp.product_code,
            "group_external_id": inp.group_external_id,
            "item_numbers": [v["item_number"] for v in variants if v["item_number"]],
        },
        gtins=gtins,
        compatibility=compatibility,
        uncertainties=sorted(set(uncertain)),
        evidence={
            "title_model_codes": title_codes,
            "defining_axes": list(axes),
            "option_key": option_key(options) if options else "",
            "approximate_axes": sorted(approximate),
        },
        identity_key=key,
    )


# --- iki kimligin karsilastirilmasi (BIRLESTIRME DEGIL; yalniz karar etiketi) -----------------

SAME_VARIANT = "same_variant"  # ayni dogrulanmis GTIN ve celismeyen eksenler
SAME_MODEL = "same_model_same_configuration"  # kesin model kodu ve konfigurasyon ayni
SAME_MODEL_DIFFERENT_CONFIGURATION = "same_model_different_configuration"
DIFFERENT = "different"
UNCERTAIN = "uncertain"
CONFLICTING = "conflicting_evidence"  # gecerli GTIN ortak ama baska kanit celisiyor


def _contradictions(a: SourceIdentity, b: SourceIdentity, shared_gtins: set[str]) -> list[str]:
    """Iki kaynak kimligin birbiriyle CELISEN kanitlari (GTIN eslesmesi bunlari gecersiz kilmaz)."""
    out: list[str] = []
    brand_a, brand_b = a.family["brand_key"], b.family["brand_key"]
    if brand_a and brand_b and brand_a != brand_b:
        out.append("brand_differs")
    approx = set(a.evidence.get("approximate_axes", ())) | set(
        b.evidence.get("approximate_axes", ())
    )
    shared = set(a.configuration) & set(b.configuration)
    out.extend(
        f"axis_differs:{k}"
        for k in sorted(shared)
        if a.configuration[k] != b.configuration[k] and k not in approx
    )
    code_a, code_b = a.model_code, b.model_code
    if (
        code_a
        and code_b
        and code_a["value"]
        and code_b["value"]
        and code_a["value"] != code_b["value"]
        and code_a["basis"] == code_b["basis"] == CODE_TITLE_CONFIRMED
    ):
        out.append("model_code_differs")
    for axis in sorted(set(a.variant_axes) & set(b.variant_axes) & {"renk"}):
        if a.variant_axes[axis] != b.variant_axes[axis]:
            out.append(f"variant_axis_differs:{axis}")
    labels_a = {v["gtin"]: v["label"] for v in a.variants if v["gtin"] in shared_gtins}
    labels_b = {v["gtin"]: v["label"] for v in b.variants if v["gtin"] in shared_gtins}
    if any(
        labels_a.get(g) and labels_b.get(g) and labels_a[g] != labels_b[g] for g in shared_gtins
    ):
        out.append("variant_label_differs")
    if a.compatibility["main_product"] != b.compatibility["main_product"]:
        out.append("main_product_vs_accessory")
    return out


def compare(a: SourceIdentity, b: SourceIdentity) -> tuple[str, list[str]]:
    """Iki kaynak kimligi icin ETIKET + nedenler. BIRLESTIRME DEGILDIR.

    GTIN BICIM dogrulamasi (kontrol basamagi, kisitli onek) ile GERCEK URUN kimligi dogrulamasi
    ayridir: gecerli bicimli GTIN yalnizca bir kanittir. Ayni gecerli GTIN, marka, model kodu,
    konfigurasyon, varyant (etiket/renk) ya da ana urun/aksesuar kanitlariyla CELISIYORSA
    `CONFLICTING` doner; `same_variant` yalnizca celiski yokken uretilir. `productCode` ve
    `productGroupId` tek basina esitlik kaniti degildir."""
    shared_gtins = set(a.gtins) & set(b.gtins)
    contradictions = _contradictions(a, b, shared_gtins)
    if shared_gtins:
        if contradictions:
            return CONFLICTING, ["gtin_format_valid_not_identity_proof", *contradictions]
        if any(v["package_level"] for v in (*a.variants, *b.variants) if v["gtin"] in shared_gtins):
            return UNCERTAIN, ["package_level_gtin_not_single_unit"]
        return SAME_VARIANT, ["shared_valid_gtin", "no_contradicting_evidence"]
    if contradictions:
        brand_or_accessory = {"brand_differs", "main_product_vs_accessory"} & set(contradictions)
        axis = [c for c in contradictions if c.startswith("axis_differs")]
        code_a, code_b = a.model_code, b.model_code
        if (
            axis
            and not brand_or_accessory
            and "model_code_differs" not in contradictions
            and code_a
            and code_b
            and code_a["value"]
            and code_a["value"] == code_b["value"]
            and code_a["basis"] == code_b["basis"] == CODE_TITLE_CONFIRMED
        ):
            return SAME_MODEL_DIFFERENT_CONFIGURATION, axis
        return DIFFERENT, contradictions
    reasons: list[str] = []
    approx = set(a.evidence.get("approximate_axes", ())) | set(
        b.evidence.get("approximate_axes", ())
    )
    if any(
        a.configuration[k] != b.configuration[k]
        for k in set(a.configuration) & set(b.configuration) & approx
    ):
        reasons.append("approximate_axis_not_comparable")
    code_a, code_b = a.model_code, b.model_code
    if (
        code_a
        and code_b
        and code_a["value"]
        and code_a["value"] == code_b["value"]
        and code_a["basis"] == code_b["basis"] == CODE_TITLE_CONFIRMED
    ):
        if set(a.configuration) != set(b.configuration):
            return UNCERTAIN, [*reasons, "configuration_axes_not_comparable"]
        return SAME_MODEL, [*reasons, "title_confirmed_model_code"]
    if a.family["source_group_id"] and a.family["source_group_id"] == b.family["source_group_id"]:
        return UNCERTAIN, [*reasons, "same_source_group_not_proof"]
    return UNCERTAIN, [*reasons, "no_verified_identity"]


# --- ozellik normalizasyonu ile baglanti (rapor/uygulama yardimcilari) ------------------------


def attribute_values(
    attributes: Iterable[Mapping[str, object]],
    category_path: str,
    vocab: Mapping[str, VocabKey] | None = None,
    key_map: Mapping[int, list[MapRow]] | None = None,
) -> dict[str, Value]:
    """Ham ozellik satirlari -> kanonik anahtar -> Value (yalniz yazilabilir/onayli olanlar)."""
    vocab = vocab if vocab is not None else load_vocab()
    key_map = key_map if key_map is not None else load_map("trendyol", vocab)
    result = attr_norm.normalize_attributes(attributes, category_path, vocab, key_map)
    return {r.key: r.value for r in result.rows}


__all__ = [
    "Failure",
    "Value",
    "parse_number",
    "IdentityInput",
    "SourceIdentity",
    "VariantInput",
    "attribute_values",
    "build_identity",
    "compare",
    "concentration_of",
    "defining_axes_for",
    "title_model_codes",
]
