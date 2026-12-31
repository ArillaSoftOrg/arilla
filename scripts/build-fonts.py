"""Builds the web UI font from upstream IBM Plex Sans Variable (decision 0388).

Run by hand, never as part of the app build:

    python3 -m venv /tmp/fonts && /tmp/fonts/bin/pip install fonttools==4.69.1 brotli==1.2.1
    git show de6e638e:apps/web/public/fonts/IBMPlexSansVar-Roman.woff2 > /tmp/source.woff2
    /tmp/fonts/bin/python scripts/build-fonts.py /tmp/source.woff2

"Plex" is a Reserved Font Name (OFL 1.1), and subsetting or instancing makes a
Modified Version, so the output is renamed. Copyright and licence records stay.
"""

import sys
from io import BytesIO
from pathlib import Path

from fontTools.subset import Options, Subsetter, parse_unicodes
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

FAMILY = "ManiCepte Sans"
OUT = Path(__file__).resolve().parent.parent / "apps/web/public/fonts"
# Latin-1, the Turkish letters, combining marks (decomposed text), punctuation,
# euro and lira, arrows and the few maths signs and ticks the interface uses.
CORE = (
    "U+0000-00FF,U+011E-011F,U+0130-0131,U+0152-0153,U+015E-015F,U+02C6,U+02DA,U+02DC,"
    "U+0300-036F,U+2000-206F,U+20AC,U+20BA,U+2122,U+2190-2199,U+2212,U+2215,U+2248,"
    "U+2264-2265,U+2713,U+FEFF,U+FFFD"
)
# Family, unique id, full, PostScript, typographic family and variation prefix names.
RENAMED_IDS = (1, 3, 4, 6, 16, 18, 21, 25)


def rename(font: TTFont) -> None:
    for record in font["name"].names:
        text = record.toUnicode()
        if record.nameID in RENAMED_IDS or (record.nameID >= 256 and "Plex" in text):
            record.string = text.replace("IBM Plex Sans", FAMILY).replace(
                "IBMPlexSans", FAMILY.replace(" ", "")
            )


def css_ranges(codepoints: list[int]) -> str:
    ranges: list[list[int]] = []
    for cp in codepoints:
        if ranges and cp == ranges[-1][1] + 1:
            ranges[-1][1] = cp
        else:
            ranges.append([cp, cp])
    return ", ".join(f"U+{a:04X}" if a == b else f"U+{a:04X}-{b:04X}" for a, b in ranges)


def main(source: str) -> None:
    core = set(parse_unicodes(CORE))
    everything = set(TTFont(source).getBestCmap())
    for name, wanted in (("core", everything & core), ("ext", everything - core)):
        font = TTFont(source, recalcTimestamp=False)
        # The width axis and weights below 400 are never used by the interface.
        instantiateVariableFont(font, {"wdth": 100, "wght": (400, 400, 700)}, inplace=True)
        # The subsetter needs a freshly parsed font after instancing.
        buffer = BytesIO()
        font.save(buffer)
        font = TTFont(buffer, recalcTimestamp=False)
        options = Options()
        options.layout_features = ["*"]
        options.name_IDs = ["*"]
        options.name_languages = ["*"]
        options.notdef_outline = True
        # Without glyph names macOS rasterises 1x text differently from upstream.
        options.glyph_names = True
        options.recalc_timestamp = False
        subsetter = Subsetter(options)
        subsetter.populate(unicodes=wanted)
        subsetter.subset(font)
        rename(font)
        font.flavor = "woff2"
        path = OUT / f"manicepte-sans-v1-{name}.woff2"
        font.save(path)
        print(path.name, path.stat().st_size, "bytes")
        print("  unicode-range:", css_ranges(sorted(wanted)) if name == "ext" else CORE)


if __name__ == "__main__":
    main(sys.argv[1])
