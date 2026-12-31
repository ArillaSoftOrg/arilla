"""Read a store's sitemaps into `crawl_url`. Lists addresses only; no product page is read."""

from __future__ import annotations

import gzip
import html
import logging
import re
from collections.abc import Iterator

import httpx
import psycopg

from collect.stores.config import Store
from collect.stores.net import BLOCK_STATUSES, HostNotAllowed, Refused, StoreClient
from collect.stores.text import address_text

logger = logging.getLogger(__name__)

MAX_SITEMAPS = 200
_LOC = re.compile(r"<loc>\s*(?:<!\[CDATA\[)?\s*(https?://[^<\]\s]+)")
_XML = re.compile(r"\.xml(\.gz)?($|\?)")

UPSERT = """
INSERT INTO crawl_url (source, external_id, url, search_text)
SELECT %s, t.external_id, t.url, t.search_text
  FROM unnest(%s::text[], %s::text[], %s::text[]) AS t(external_id, url, search_text)
ON CONFLICT (source, external_id) DO UPDATE
   SET url = EXCLUDED.url, last_seen_at = now()
"""


class Blocked(Exception):
    def __init__(self, status: int) -> None:
        super().__init__(f"http_{status}")
        self.status = status


def _decode(content: bytes) -> str:
    if content[:2] == b"\x1f\x8b":
        content = gzip.decompress(content)
    return content.decode("utf-8", "replace")


def product_addresses(client: StoreClient) -> Iterator[dict[str, str]]:
    """Batches of `{external_id: url}`, one per product sitemap."""
    store: Store = client.store
    queue, seen = [store.sitemap], set()
    while queue and len(seen) < MAX_SITEMAPS:
        address = queue.pop(0)
        if address in seen:
            continue
        seen.add(address)
        try:
            response = client.get(address)
        except (Refused, HostNotAllowed, httpx.HTTPError) as error:
            logger.warning("%s: sitemap skipped (%s)", store.slug, type(error).__name__)
            continue
        if response.status_code in BLOCK_STATUSES:
            raise Blocked(response.status_code)
        if response.status_code != 200:
            continue
        locations = [html.unescape(value) for value in _LOC.findall(_decode(response.content))]
        children = [value for value in locations if _XML.search(value)]
        if children:
            queue.extend(value for value in children if store.product_map.search(value))
            continue
        found = {}
        for url in locations:
            external_id = store.external_id(url)
            if external_id:
                found[external_id] = url
        if found:
            yield found


def index_store(conn: psycopg.Connection, client: StoreClient) -> int:
    slug = client.store.slug
    total = 0
    for batch in product_addresses(client):
        ids = list(batch)
        with conn.transaction(), conn.cursor() as cur:
            cur.execute(
                UPSERT,
                (slug, ids, [batch[i] for i in ids], [address_text(batch[i]) for i in ids]),
            )
        total += len(ids)
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            """INSERT INTO crawl_store (source, indexed_at) VALUES (%s, now())
               ON CONFLICT (source) DO UPDATE SET indexed_at = now(), updated_at = now()""",
            (slug,),
        )
    return total
