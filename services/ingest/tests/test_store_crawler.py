"""Server-side store crawler (decision 0389). No network: every response is built here."""

from __future__ import annotations

import ast
import gzip
import json
import os
from dataclasses import replace
from pathlib import Path

import httpx
import psycopg
import pytest

from collect.stores import __main__ as cli
from collect.stores.config import STORES
from collect.stores.crawl import crawl_store, due_targets, parse_product
from collect.stores.demand import process_demand
from collect.stores.index import Blocked, index_store
from collect.stores.net import HostNotAllowed, Refused, StoreClient
from collect.stores.text import address_text, query_tokens
from db.connection import env
from feeds.auto_import import DEFAULT_SOURCES
from feeds.intake import SOURCES, merge_run
from platforms import registry

ROOT = Path(__file__).resolve().parents[1]
KOTON = STORES["koton"]
SITEMAP_HOST = "https://s3.eu-central-1.amazonaws.com/f58f3a/sitemaps/sitemaps"
SHIRT = "https://www.koton.com/oversize-gomlek-beyaz-4100458/"
JEANS = "https://www.koton.com/bol-kesim-kot-pantolon-mavi-4213640/"


def product_page(name: str, price: str, *, currency: str = "TRY", stock: str = "InStock") -> str:
    node = {
        "@context": "https://schema.org",
        "@type": "Product",
        "name": name,
        "brand": {"@type": "Brand", "name": "Koton"},
        "image": ["https://img.example.test/1.jpg"],
        "gtin13": "8690000000001",
        "offers": {
            "@type": "Offer",
            "price": price,
            "priceCurrency": currency,
            "availability": f"https://schema.org/{stock}",
        },
    }
    return (
        f'<html><head><script type="application/ld+json">{json.dumps(node)}</script></head></html>'
    )


class FakeStore:
    def __init__(self, pages: dict[str, tuple[int, bytes]]) -> None:
        self.pages = pages
        self.requested: list[str] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        self.requested.append(url)
        status, body = self.pages.get(url, (404, b""))
        return httpx.Response(status, content=body)

    def client(self, store=KOTON) -> StoreClient:
        return StoreClient(store, transport=httpx.MockTransport(self), sleep=lambda _: None)


def koton_pages(**overrides: tuple[int, bytes]) -> dict[str, tuple[int, bytes]]:
    urlset = "".join(f"<url><loc>{u}</loc></url>" for u in (SHIRT, JEANS))
    pages = {
        "https://www.koton.com/robots.txt": (200, b"User-agent: *\nDisallow: /sepet\n"),
        "https://www.koton.com/sitemap.xml": (
            200,
            f"<sitemapindex><loc>{SITEMAP_HOST}/sitemap-categories-1.xml.gz</loc>"
            f"<loc>{SITEMAP_HOST}/sitemap-products-1.xml.gz</loc></sitemapindex>".encode(),
        ),
        f"{SITEMAP_HOST}/sitemap-products-1.xml.gz": (
            200,
            gzip.compress(f"<urlset>{urlset}</urlset>".encode()),
        ),
        SHIRT: (200, product_page("Oversize Gömlek Beyaz", "499.99").encode()),
        JEANS: (200, product_page("Bol Kesim Kot Pantolon Mavi", "899.99").encode()),
    }
    pages.update(overrides)
    return pages


# --- pure ------------------------------------------------------------------------------------


def test_every_store_is_registered_everywhere_the_import_needs_it():
    for slug, store in STORES.items():
        definition = registry.get(slug)
        assert definition is not None and definition.listing_only, slug
        assert store.host.endswith(definition.merchant.domain), slug
        assert slug in SOURCES and slug in DEFAULT_SOURCES, slug


@pytest.mark.parametrize(
    ("slug", "url", "external_id"),
    [
        ("gratis", "https://www.gratis.com/maskara/gosh-002-brown-p-10218507", "10218507"),
        ("koton", "https://www.koton.com/kolsuz-bluz-ekru-4198856-1/", "4198856-1"),
        ("koton", JEANS, "4213640"),
        ("beymen", "https://www.beymen.com/tr/p_guess-kadin-kemer_2064705", "2064705"),
        ("dermoeczanem", "https://www.dermoeczanem.com/svr-peel-150-ml", "svr-peel-150-ml"),
        (
            "damattween",
            "https://www.damattween.com/damat-gomlek-8684478849723/",
            "8684478849723",
        ),
        ("king", "https://www.king.com.tr/products/k-ing-k5104", "k-ing-k5104"),
        ("fakir", "https://www.fakir.com.tr/airbee-temizleyici", "airbee-temizleyici"),
    ],
)
def test_product_address_gives_its_id(slug: str, url: str, external_id: str):
    assert STORES[slug].external_id(url) == external_id


@pytest.mark.parametrize(
    ("slug", "url"),
    [
        ("koton", "https://www.koton.com/kadin-gomlek/"),
        ("king", "https://www.king.com.tr/de/products/p637y"),
        ("fakir", "https://www.fakir.com.tr/blog/yazi"),
        ("beymen", "https://evil.example/tr/p_x_2064705"),
    ],
)
def test_other_addresses_are_not_products(slug: str, url: str):
    assert STORES[slug].external_id(url) is None


def test_parse_product_keeps_only_structured_lira_prices():
    record = parse_product(product_page("Gömlek", "1.299,90"))
    assert record is not None
    assert (record.price_minor, record.in_stock, record.gtin) == (129_990, True, "8690000000001")
    assert parse_product(product_page("Shirt", "10.00", currency="USD")) is None
    assert parse_product("<html><title>Gömlek</title><body>499 TL</body></html>") is None


def test_a_shown_discount_wins_over_the_structured_list_price():
    def block(amount: str) -> str:
        return (
            f'<div class="product__price ">\n   {amount}\n'
            '<span class="product__price--currency">TL</span>\n </div>'
        )

    plain = product_page("Gömlek", "7950")
    discounted = (
        plain + f'<div class="product__retail__price">\n {block("7.950")}\n</div>\n{block("5.565")}'
    )
    damat = STORES["damattween"]
    record = parse_product(discounted, damat)
    assert record is not None
    assert (record.price_minor, record.list_price_minor) == (556_500, 795_000)
    assert parse_product(plain, damat).price_minor == 795_000
    # A discount we cannot read is not recorded at the list price.
    assert parse_product(plain + '<div class="product__retail__price"></div>', damat) is None


def test_query_and_address_fold_the_same_way():
    assert query_tokens("Mavi bol kesim KOT arıyorum") == ["mavi", "bol", "kesim", "kot"]
    assert address_text(JEANS).startswith("bol kesim kot pantolon mavi")
    assert query_tokens("500 tl altı") == []


# --- outbound limits -------------------------------------------------------------------------


@pytest.mark.parametrize(
    "url",
    [
        "https://api.jina.ai/v1/embeddings",
        "https://generativelanguage.googleapis.com/v1beta/models",
        "https://serpapi.com/search",
        "https://api.admitad.com/token/",
        "http://www.koton.com/",
    ],
)
def test_nothing_but_the_store_can_be_requested(url: str):
    site = FakeStore({})
    with site.client() as client, pytest.raises(HostNotAllowed):
        client._send(url)
    assert site.requested == []


def test_redirect_off_the_store_is_not_followed():
    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request.url.host)
        if request.url.path == "/robots.txt":
            return httpx.Response(404)
        return httpx.Response(302, headers={"location": "https://serpapi.com/search"})

    client = StoreClient(KOTON, transport=httpx.MockTransport(handler), sleep=lambda _: None)
    with client, pytest.raises(HostNotAllowed):
        client.get(SHIRT)
    assert set(calls) == {"www.koton.com"}


def test_robots_disallow_and_unreadable_robots_stop_the_request():
    for robots in ((200, b"User-agent: *\nDisallow: /\n"), (503, b"")):
        site = FakeStore({"https://www.koton.com/robots.txt": robots})
        with site.client() as client, pytest.raises(Refused):
            client.get(SHIRT)
        assert SHIRT not in site.requested


def test_crawler_code_imports_no_provider_client():
    banned = ("jina", "gemini", "serpapi", "admitad", "enrich", "affiliate", "pricing")
    for path in (ROOT / "collect" / "stores").glob("*.py"):
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if isinstance(node, ast.Import):
                names = [alias.name for alias in node.names]
            elif isinstance(node, ast.ImportFrom):
                names = [node.module or ""]
            else:
                continue
            for name in names:
                assert not any(word in name.lower() for word in banned), f"{path.name}: {name}"


# --- end to end against a local database ------------------------------------------------------

needs_db = pytest.mark.skipif(not env("DATABASE_URL"), reason="DATABASE_URL yok")


@pytest.fixture
def db():
    owner = os.environ.get("DATABASE_URL_OWNER") or env("DATABASE_URL")
    with psycopg.connect(owner, autocommit=True) as conn:
        conn.execute(
            "TRUNCATE crawl_url, crawl_store, product_demand, catalog_intake_record,"
            " collection_run, collection_usage_day CASCADE"
        )
        conn.execute("UPDATE collection_source SET enabled = TRUE WHERE source = 'koton'")
        cli.ensure_merchant(conn, "koton")
    with psycopg.connect(env("DATABASE_URL"), autocommit=True) as conn:
        yield conn


@needs_db
def test_demand_to_offer_without_any_other_host(db: psycopg.Connection):
    site = FakeStore(koton_pages())
    with site.client() as client:
        assert index_store(db, client) == 2
        db.execute("INSERT INTO product_demand (query_key) VALUES ('mavi kot pantolon')")
        assert process_demand(db, ["koton"]) == 1

        first = crawl_store(db, client, batch=1)
        assert (first.requested, first.collected, first.stopped) == (1, 1, None)
    # The demanded product goes first.
    assert JEANS in site.requested and SHIRT not in site.requested

    assert first.run_id is not None
    # Same kind of connection as `feeds collect-merge`: FeedSync needs a transaction.
    with psycopg.connect(env("DATABASE_URL")) as merge:
        report = merge_run(merge, first.run_id)
    # "duplicate": the same file was already applied by an earlier run of this test database.
    assert report.status in ("success", "duplicate") and report.records == 1
    title, price, in_stock = db.execute(
        "SELECT o.title_raw, o.current_price, o.in_stock FROM offer o"
        " JOIN merchant m ON m.id = o.merchant_id WHERE m.slug = 'koton'"
        " AND o.external_id = '4213640'"
    ).fetchone()
    assert (title, price, in_stock) == ("Bol Kesim Kot Pantolon Mavi", 89_999, True)

    hosts = {httpx.URL(url).host for url in site.requested}
    assert hosts <= KOTON.hosts
    used = db.execute("SELECT requests FROM collection_usage_day WHERE source = 'koton'").fetchone()
    assert used == (1,)
    status = db.execute("SELECT status, matched_count FROM product_demand").fetchone()
    assert status == ("queued", 1)


@needs_db
def test_a_refusal_pauses_the_store(db: psycopg.Connection):
    site = FakeStore(koton_pages(**{SHIRT: (403, b""), JEANS: (403, b"")}))
    with site.client() as client:
        index_store(db, client)
        first = crawl_store(db, client, batch=2)
        assert (first.requested, first.stopped) == (1, "http_403")
        again = crawl_store(db, client, batch=2)
    assert again.stopped == "paused:http_403" and again.requested == 0


@needs_db
def test_blocked_sitemap_is_reported(db: psycopg.Connection):
    site = FakeStore(koton_pages(**{"https://www.koton.com/sitemap.xml": (503, b"")}))
    with site.client() as client, pytest.raises(Blocked):
        index_store(db, client)


@needs_db
def test_disabled_source_is_never_requested(db: psycopg.Connection):
    site = FakeStore(koton_pages())
    with site.client() as client:
        index_store(db, client)
        with psycopg.connect(os.environ["DATABASE_URL_OWNER"], autocommit=True) as owner:
            owner.execute("UPDATE collection_source SET enabled = FALSE WHERE source = 'koton'")
        site.requested.clear()
        assert crawl_store(db, client, batch=5).stopped == "source_disabled"
    assert site.requested == []


@needs_db
def test_a_removed_page_is_reported_out_of_stock(db: psycopg.Connection):
    site = FakeStore(koton_pages())
    with site.client() as client:
        index_store(db, client)
        crawl_store(db, client, batch=5)
        site.pages[JEANS] = (404, b"")
        db.execute("UPDATE crawl_url SET next_fetch_at = now() WHERE external_id = '4213640'")
        second = crawl_store(db, client, batch=5)
    row = db.execute(
        "SELECT in_stock, price_minor FROM catalog_intake_record WHERE run_id = %s",
        (second.run_id,),
    ).fetchone()
    assert row == (False, 89_999)


@needs_db
def test_a_shared_run_quota_is_not_used_up(db: psycopg.Connection):
    spaced = replace(KOTON, hours_between_runs=6)
    site = FakeStore(koton_pages())
    with site.client(spaced) as client:
        index_store(db, client)
        assert crawl_store(db, client, batch=1).collected == 1
        assert crawl_store(db, client, batch=1).stopped == "run_spacing"
    assert STORES["gratis"].hours_between_runs == 6


def test_empty_switch_does_nothing(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv("CRAWL_STORES", raising=False)
    assert cli.enabled_stores() == []
    assert cli.run([], 10) == 0


@needs_db
def test_collected_products_are_read_daily_without_ending_discovery(db: psycopg.Connection):
    def add(prefix: str, count: int, price: int | None, age: str) -> None:
        for number in range(count):
            db.execute(
                """INSERT INTO crawl_url (source, external_id, url, last_price_minor,
                       last_outcome, last_fetched_at, next_fetch_at, search_text)
                   VALUES ('koton', %s, %s, %s, %s,
                       now() - %s::interval,
                       now() + CASE WHEN %s::int IS NULL THEN '0'
                                    ELSE '13 days' END::interval, '')""",
                (
                    f"{prefix}{number}",
                    f"https://www.koton.com/{prefix}{number}/",
                    price,
                    "ok" if price else None,
                    age,
                    price,
                ),
            )

    add("old", 10, 100, "2 days")
    add("today", 3, 100, "1 hour")
    add("new", 10, None, "0")

    picked = [target.external_id for target in due_targets(db, "koton", 10)]
    assert sum(i.startswith("old") for i in picked) == 8
    assert sum(i.startswith("new") for i in picked) == 2
    # Unused room goes to the other group.
    assert len(due_targets(db, "koton", 100)) == 20
