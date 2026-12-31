"""One entry per store. Identity rules (address -> external id) live in `platforms.registry`."""

from __future__ import annotations

import re
from dataclasses import dataclass, replace

from platforms import registry


@dataclass(frozen=True)
class Store:
    slug: str
    host: str
    sitemap: str
    #: Which child sitemaps list products. Also the only off-host sitemap addresses followed.
    product_map: re.Pattern[str]
    #: Hosts, besides `host`, that serve this store's sitemaps (declared by the store itself).
    extra_hosts: tuple[str, ...] = ()
    interval_seconds: float = 4.0
    #: Set when the page's structured data carries the LIST price while a discount is shown.
    #: Group 1 is the struck price, group 2 the price actually asked.
    discount: re.Pattern[str] | None = None
    #: Present whenever a discount is shown; if it is and `discount` does not match, the page
    #: is not recorded rather than recorded at the wrong price.
    discount_marker: str = ""
    #: For a source whose run quota is shared with the browser collection (Gratis: 100 a week).
    hours_between_runs: int = 0

    @property
    def hosts(self) -> frozenset[str]:
        return frozenset((self.host, *self.extra_hosts))

    def external_id(self, url: str) -> str | None:
        """Id of a product address, or None when the address is not a product of this store."""
        definition = registry.get(self.slug)
        if definition is None or definition.identity is None:
            return None
        match = definition.identity.url_pattern.match(url)
        return match.group(1) if match else None


def _store(slug: str, host: str, path: str, product_map: str, *extra: str) -> Store:
    return Store(slug, host, f"https://{host}{path}", re.compile(product_map), extra)


_AMOUNT = r"\s*([0-9]{1,3}(?:\.[0-9]{3})*(?:,[0-9]{2})?|[0-9]+(?:,[0-9]{2})?)\s*"
_BLOCK = (
    r'<div class="product__price ">'
    + _AMOUNT
    + r'<span class="product__price--currency">TL</span>\s*</div>'
)
_AKINON_DISCOUNT = re.compile(
    r'<div class="product__retail__price">\s*' + _BLOCK + r"\s*</div>\s*" + _BLOCK
)


STORES: dict[str, Store] = {
    store.slug: store
    for store in (
        # 6 hours = 28 runs a week, leaving the rest of the quota to the browser collection.
        replace(
            _store("gratis", "www.gratis.com", "/sitemap.xml", r"/sitemap/Product-tr-TRY"),
            hours_between_runs=6,
        ),
        _store(
            "koton",
            "www.koton.com",
            "/sitemap.xml",
            r"^https://s3\.eu-central-1\.amazonaws\.com/f58f3a/sitemaps/.*sitemap-products",
            "s3.eu-central-1.amazonaws.com",
        ),
        _store("beymen", "www.beymen.com", "/tr/sitemap.xml", r"/tr/product_\d+\.xml"),
        _store("dermoeczanem", "www.dermoeczanem.com", "/sitemap.xml", r"/product\d*\.xml"),
        # JSON-LD says 7.950 while the page asks 5.565 (measured 31 December 2026).
        replace(
            _store("damattween", "www.damattween.com", "/sitemap.xml", r"/sitemap-products"),
            discount=_AKINON_DISCOUNT,
            discount_marker="product__retail__price",
        ),
        _store("king", "www.king.com.tr", "/sitemap.xml", r"\.com\.tr/sitemap_products_"),
        _store("fakir", "www.fakir.com.tr", "/xml/sitemap/sitemap.xml", r"/product\d*\.xml"),
    )
}
