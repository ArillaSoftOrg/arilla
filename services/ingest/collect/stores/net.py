"""Outbound HTTP for the crawler: a store's own hosts only, at its pace, robots first."""

from __future__ import annotations

import time
from collections.abc import Callable
from urllib.parse import urljoin, urlsplit

import httpx

from collect.link.robots import USER_AGENT
from collect.link.safe_http import GuardedTransport
from collect.robots_policy import evaluate_robots
from collect.stores.config import Store

#: The store says stop. We stop; no retry, no other identity, no proxy.
BLOCK_STATUSES = frozenset({401, 403, 429, 503})
MAX_BYTES = 30_000_000
MAX_REDIRECTS = 3


class HostNotAllowed(Exception):
    pass


class Refused(Exception):
    """robots.txt does not allow this address, or could not be read."""


class AllowlistTransport(httpx.BaseTransport):
    """Every request, including each redirect hop, passes this check before any socket."""

    def __init__(self, hosts: frozenset[str], inner: httpx.BaseTransport) -> None:
        self._hosts = hosts
        self._inner = inner

    def handle_request(self, request: httpx.Request) -> httpx.Response:
        if request.url.scheme != "https" or request.url.host not in self._hosts:
            raise HostNotAllowed(request.url.host)
        return self._inner.handle_request(request)

    def close(self) -> None:
        self._inner.close()


class StoreClient:
    def __init__(
        self,
        store: Store,
        *,
        transport: httpx.BaseTransport | None = None,
        sleep: Callable[[float], None] = time.sleep,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.store = store
        self._sleep = sleep
        self._clock = clock
        self._last = float("-inf")
        self._interval = store.interval_seconds
        self._robots: str | None = None
        self._http = httpx.Client(
            transport=AllowlistTransport(store.hosts, transport or GuardedTransport()),
            timeout=httpx.Timeout(20.0, connect=5.0),
            follow_redirects=False,
            trust_env=False,
            headers={"User-Agent": USER_AGENT},
        )

    def close(self) -> None:
        self._http.close()

    def __enter__(self) -> StoreClient:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()

    def _wait(self) -> None:
        remaining = self._last + self._interval - self._clock()
        if remaining > 0:
            self._sleep(remaining)
        self._last = self._clock()

    def _send(self, url: str) -> httpx.Response:
        self._wait()
        with self._http.stream("GET", url) as response:
            body = bytearray()
            for chunk in response.iter_bytes():
                body += chunk
                if len(body) > MAX_BYTES:
                    raise httpx.DecodingError("response too large", request=response.request)
            headers = [
                (name, value)
                for name, value in response.headers.multi_items()
                if name.lower() not in ("content-encoding", "content-length", "transfer-encoding")
            ]
            return httpx.Response(
                response.status_code,
                headers=headers,
                content=bytes(body),
                request=response.request,
            )

    def robots(self) -> str:
        """The store's robots.txt. Missing (404) means no rule; anything unclear means stop."""
        if self._robots is None:
            response = self._send(f"https://{self.store.host}/robots.txt")
            if response.status_code == 404:
                self._robots = ""
            elif response.status_code == 200:
                self._robots = response.text
            else:
                raise Refused(f"robots_http_{response.status_code}")
        return self._robots

    def get(self, url: str) -> httpx.Response:
        """One address. Redirects are followed by hand so robots applies to every hop."""
        for _ in range(MAX_REDIRECTS + 1):
            parts = urlsplit(url)
            # robots.txt is per host; other hosts are sitemap files the store itself declared.
            if parts.netloc == self.store.host:
                path = (parts.path or "/") + (f"?{parts.query}" if parts.query else "")
                refusal, delay = evaluate_robots(self.robots(), [path], USER_AGENT)
                if refusal:
                    raise Refused(refusal)
                if delay:
                    self._interval = max(self.store.interval_seconds, min(delay, 60.0))
            response = self._send(url)
            if response.status_code not in (301, 302, 303, 307, 308):
                return response
            url = urljoin(url, response.headers.get("location", ""))
        return response
