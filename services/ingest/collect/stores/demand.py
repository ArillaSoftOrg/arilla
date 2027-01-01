"""Match unanswered searches against the local address index and put the hits first in line.

Runs entirely in the database: no search text leaves the server.
"""

from __future__ import annotations

from collections.abc import Sequence

import psycopg

from collect.stores.text import query_tokens

PER_STORE = 5
PER_DEMAND = 20
#: A demand is not looked up again before this, however often it is searched.
REPEAT_AFTER = "7 days"
#: An address read this recently is not read again for a new demand.
FRESH_FOR = "24 hours"

PENDING = """
SELECT id, query_key FROM product_demand
 WHERE status = 'pending'
    OR (last_requested_at > processed_at AND processed_at < now() - %s::interval)
 ORDER BY request_count DESC, id
 LIMIT %s
"""

MATCH = """
WITH hits AS (
    SELECT u.source, u.external_id,
           row_number() OVER (PARTITION BY u.source
                              ORDER BY length(u.search_text), u.external_id) AS n
      FROM crawl_url u
     WHERE u.source = ANY(%(sources)s)
       AND to_tsvector('simple', u.search_text) @@ to_tsquery('simple', %(query)s)
       AND (u.last_fetched_at IS NULL OR u.last_fetched_at < now() - %(fresh)s::interval)
     LIMIT 2000
)
UPDATE crawl_url c
   SET demanded_at = now(), next_fetch_at = now()
  FROM (SELECT source, external_id FROM hits WHERE n <= %(per_store)s
         ORDER BY n, source, external_id LIMIT %(total)s) h
 WHERE c.source = h.source AND c.external_id = h.external_id
"""


def process_demand(conn: psycopg.Connection, sources: Sequence[str], limit: int = 100) -> int:
    """Returns how many addresses were moved to the front of the queue."""
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(PENDING, (REPEAT_AFTER, limit))
        rows = cur.fetchall()
    total = 0
    for demand_id, key in rows:
        tokens = query_tokens(str(key))
        with conn.transaction(), conn.cursor() as cur:
            matched = 0
            if tokens:
                cur.execute(
                    MATCH,
                    {
                        "sources": list(sources),
                        # Prefix match: "makine" finds "makinesi".
                        "query": " & ".join(f"{token}:*" for token in tokens),
                        "fresh": FRESH_FOR,
                        "per_store": PER_STORE,
                        "total": PER_DEMAND,
                    },
                )
                matched = cur.rowcount
            cur.execute(
                """UPDATE product_demand
                      SET status = %s, matched_count = %s, processed_at = now()
                    WHERE id = %s""",
                ("queued" if matched else "no_candidates", matched, demand_id),
            )
        total += matched
    return total
