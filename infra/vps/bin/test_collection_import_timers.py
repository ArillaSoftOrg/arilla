"""Toplama kosusu otomatik aktarimi birimlerinin tutarliligi (ag yok, docker yok; karar 0228):
python3 infra/vps/bin/test_collection_import_timers.py
"""

import re
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
SYSTEMD = HERE.parent / "systemd"
FEEDS = HERE.parent.parent.parent / "services" / "ingest" / "feeds"
RUN_PREFIX = (
    "/usr/bin/docker compose --env-file /opt/arilla/compose.env -f /opt/arilla/compose.prod.yml "
    "--profile feeds run --rm -e JOB_RUN_TRIGGER=cron "
)


def directives(path: Path) -> list[tuple[str, str]]:
    out = []
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith(("#", "[")) or "=" not in line:
            continue
        key, value = line.split("=", 1)
        out.append((key, value))
    return out


def seconds(value: str) -> int:
    total = 0
    for amount, unit in re.findall(r"(\d+)\s*(h|min|m|s)?", value):
        total += int(amount) * {"h": 3600, "min": 60, "m": 60, "s": 1, "": 1}[unit]
    return total


class CollectionImportUnitsTest(unittest.TestCase):
    def setUp(self):
        self.service = directives(SYSTEMD / "arilla-collection-import.service")
        self.timer = directives(SYSTEMD / "arilla-collection-import.timer")
        self.keys = dict(self.service)
        self.guard = (HERE / "collection-import-guard").read_text(encoding="utf-8")
        self.module = (FEEDS / "auto_import.py").read_text(encoding="utf-8")

    def test_service_is_oneshot_with_alert_and_guard(self):
        self.assertEqual(self.keys.get("Type"), "oneshot")
        self.assertEqual(self.keys.get("OnFailure"), "arilla-alert@%n.service")
        self.assertEqual(
            self.keys.get("ExecCondition"), "/opt/arilla/vps/bin/collection-import-guard"
        )

    def test_exec_start_runs_auto_import_against_the_shared_embedder(self):
        starts = [v for k, v in self.service if k == "ExecStart"]
        self.assertEqual(len(starts), 1)
        command = starts[0]
        self.assertTrue(command.startswith(RUN_PREFIX), command)
        rest = command[len(RUN_PREFIX) :]
        self.assertIn("-e EMBED_BGE_M3_URL=http://embed-query:8080", rest)
        self.assertTrue(rest.endswith("feeds python -m feeds auto-import"), rest)
        # Yurt disi yayin onayi bu hatta verilmez.
        self.assertNotIn("CATALOG_PUBLISH_FOREIGN_APPROVED", command)
        self.assertNotIn("--dry-run", command)

    def test_publish_budget_ends_before_the_unit_timeout(self):
        budget = int(re.search(r"DEFAULT_AUTO_MAX_SECONDS = ([\d_]+)", self.module).group(1).replace("_", ""))
        timeout = seconds(self.keys["TimeoutStartSec"])
        self.assertLess(budget, timeout)
        self.assertGreaterEqual(timeout - budget, 10 * 60)  # birlestirme + vektor payi

    def test_timer_polls_every_two_minutes_without_catch_up(self):
        calendars = [v for k, v in self.timer if k == "OnCalendar"]
        self.assertEqual(calendars, ["*-*-* *:00/2:00 UTC"])
        self.assertEqual(dict(self.timer).get("Persistent"), "false")

    def test_guard_skips_with_exit_one_and_only_reads(self):
        self.assertTrue(self.guard.startswith("#!/usr/bin/env bash"))
        self.assertIn("exit 1", self.guard)
        self.assertIn("SET default_transaction_read_only = on", self.guard)
        for unit in ("arilla-backup-full", "arilla-backup-diff", "arilla-restore-test"):
            self.assertIn(unit, self.guard)
        for word in ("INSERT", "UPDATE", "DELETE"):
            self.assertNotIn(word, self.guard)

    def test_guard_and_module_agree_on_pending_work(self):
        # Ayni tablolar ve kosullar: kapanmis + birlesmemis kosu, yarim yayin, vektor eksigi.
        for fragment in (
            "r.status = 'completed'",
            "c.merged_at IS NULL",
            "job = 'collection_import'",
            "publish_pending",
            "embed_failed",
            "embed_backoff",
            "product_text_embedding_d1024",
            "p.publication_state = 'published'",
            "p.offer_count > 0",
        ):
            self.assertIn(fragment, self.guard, fragment)
            self.assertIn(fragment, self.module, fragment)
        self.assertIn("EMBED_BACKOFF_MINUTES = 30", self.module)
        self.assertIn("interval '30 minutes'", self.guard)
        sources = (
            "hepsiburada trendyol n11 pttavm pazarama gratis rossmann "
            "koton beymen dermoeczanem damattween king fakir"
        ).split()
        for slug in sources:
            self.assertIn(f'"{slug}"', self.module, slug)
        self.assertIn(", ".join(f"'{slug}'" for slug in sources), self.guard)
        self.assertIn('DEFAULT_EMBED_MODEL = "bge-m3-5617a9f6"', self.module)
        self.assertIn("bge-m3-5617a9f6", self.guard)

    def test_installer_is_opt_in_and_reversible(self):
        text = (HERE / "collection-import-timers").read_text(encoding="utf-8")
        self.assertIn("--confirm", text)
        self.assertIn("UNIT=arilla-collection-import", text)
        for command in ("preflight)", "install)", "status)", "disable)"):
            self.assertIn(command, text)
        self.assertIn("auto-import --dry-run", text)
        self.assertNotIn("sed -i", text)

    def test_job_name_matches(self):
        main = (FEEDS / "__main__.py").read_text(encoding="utf-8")
        self.assertIn('job_run.track("collection_import")', main)

    def test_alert_unit_exists(self):
        self.assertTrue((SYSTEMD / "arilla-alert@.service").exists())


if __name__ == "__main__":
    unittest.main()
