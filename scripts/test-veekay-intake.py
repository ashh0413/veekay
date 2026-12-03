"""Exercise the opt-in synthetic intake against real localhost preview processes."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import closing, contextmanager, ExitStack
from http.client import HTTPConnection
import json
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import sys
from tempfile import TemporaryDirectory, TemporaryFile
import unittest
from uuid import uuid4

from veekay_demo_store import DESKS, INTAKE_SQL, display_model_ids, safe_path, serialize_request

SCRIPT = Path(__file__).with_name("preview-veekay.py")
MANAGER = SCRIPT.with_name("manage-veekay-intake.py")
API_PATH = "/api/preview-intake"
LEGACY_MAP = SCRIPT.parents[1] / "content" / "veekay-legacy-paths.json"


@contextmanager
def preview(*options):
    with TemporaryFile(mode="w+", encoding="utf-8") as errors:
        process = subprocess.Popen(
            [sys.executable, "-B", str(SCRIPT), "--port", "0", *options],
            stdout=subprocess.PIPE, stderr=errors, text=True, encoding="utf-8",
        )
        try:
            startup = process.stdout.readline().strip()
            match = re.fullmatch(r"Veekay local preview at http://127\.0\.0\.1:(\d+)/", startup)
            if not match:
                errors.seek(0)
                raise RuntimeError(f"Preview failed to start: {startup} {errors.read()}")
            yield int(match[1])
        finally:
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait(timeout=5)
            process.stdout.close()


class IntakePreviewTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        session = ExitStack()
        cls.addClassCleanup(session.close)
        directory = Path(session.enter_context(TemporaryDirectory(prefix="veekay-intake-test-")))
        cls.directory = directory
        cls.database = directory / "private" / "requests.sqlite3"
        cls.port = session.enter_context(preview("--demo-intake", "--demo-db", str(cls.database)))
        cls.disabled_port = session.enter_context(preview())

    def request(self, method, body=None, *, port=None, path=API_PATH, headers=None):
        port = port or self.port
        supplied = {"Origin": f"http://127.0.0.1:{port}", "Content-Type": "application/json"}
        supplied.update(headers or {})
        supplied = {key: value for key, value in supplied.items() if value is not None}
        if body is not None and not isinstance(body, bytes):
            body = json.dumps(body).encode("utf-8")
        with closing(HTTPConnection("127.0.0.1", port, timeout=6)) as client:
            client.request(method, path, body=body, headers=supplied)
            response = client.getresponse()
            result = response.read()
            if response.headers.get_content_type() == "application/json":
                result = json.loads(result)
            return response.status, result, response.headers

    def operator(self, *command, database=None, ok=True):
        process = subprocess.run(
            [sys.executable, "-B", str(MANAGER), "--db", str(database or self.database), *map(str, command)],
            capture_output=True, text=True, encoding="utf-8", timeout=25,
        )
        if not ok:
            self.assertEqual(process.returncode, 2, process.stderr)
            return process.stderr
        self.assertEqual(process.returncode, 0, process.stderr)
        return json.loads(process.stdout)

    @staticmethod
    def fixture():
        return {
            "mode": "demo",
            "key": str(uuid4()),
            "scenario": "sheet-signage",
            "lines": [{"id": "mimaki-jfx200-2513-ex", "qty": 2, "role": "required"}],
        }

    def test_capability_opt_in_and_static_boundaries(self):
        status, data, headers = self.request("GET")
        self.assertEqual((status, data), (200, {"enabled": True}))
        self.assertEqual(headers["Cache-Control"], "no-store")
        self.assertEqual(headers["X-Robots-Tag"], "noindex, follow")
        self.assertIsNone(headers["Access-Control-Allow-Origin"])
        self.assertEqual(self.request("GET", port=self.disabled_port)[:2], (200, {"enabled": False}))
        self.assertEqual(self.request("POST", self.fixture(), port=self.disabled_port)[0], 404)
        for target in ["/scripts/preview-veekay.py", "/knowledge/veekay/README.md", "/js/catalogue-market.js",
                       "/backend/intake/001-storage.sql"]:
            with self.subTest(target=target):
                self.assertEqual(self.request("GET", path=target)[0], 404)
        self.assertEqual(self.request("GET", path="/products")[0], 200)
        status, _, headers = self.request("GET", path="/products.html?view=catalogue&q=vinyl")
        self.assertEqual((status, headers["Location"]), (308, "/products?view=catalogue&q=vinyl"))

    def test_legacy_routes_use_local_reviewed_destinations(self):
        routes = json.loads(LEGACY_MAP.read_text(encoding="utf-8"))
        for source, target in routes.items():
            with self.subTest(source=source):
                status, _, headers = self.request("GET", path=source)
                self.assertEqual((status, headers["Location"]), (302, target))
                self.assertEqual(headers["X-Robots-Tag"], "noindex, follow")
                self.assertEqual(self.request("HEAD", path=target)[0], 200)
        status, _, headers = self.request("HEAD", path="/about.html")
        self.assertEqual((status, headers["Location"]), (308, "/about"))
        self.assertEqual(self.request("HEAD", path="/about")[0], 200)
        self.assertEqual(self.request("GET", path="/printers/unreviewed-model")[0], 404)

    def test_idempotency_and_restart(self):
        fixture = self.fixture()
        first, saved, _ = self.request("POST", fixture)
        self.assertEqual(first, 201)
        self.assertEqual(saved["status"], "stored_locally")
        self.assertFalse(saved["reused"])
        self.assertRegex(saved["receipt"], r"^VK-DEMO-[0-9A-F]{16}$")
        with preview("--demo-intake", "--demo-db", str(self.database)) as new_port:
            status, reused, _ = self.request("POST", fixture, port=new_port)
        self.assertEqual(status, 200)
        self.assertEqual(reused, {**saved, "reused": True})
        fixture["lines"][0]["qty"] = 3
        self.assertEqual(self.request("POST", fixture)[0], 409)
        with closing(sqlite3.connect(self.database)) as db:
            rows = db.execute(
                "SELECT synthetic_data, receipt FROM preview_intake WHERE request_key = ?", (fixture["key"],)
            ).fetchall()
        self.assertEqual(len(rows), 1)
        data, receipt = rows[0]
        self.assertEqual(receipt, saved["receipt"])
        self.assertEqual(json.loads(data), {
            "scenario": "sheet-signage", "lines": [{**fixture["lines"][0], "qty": 2}],
        })

    def test_parallel_retries_share_one_receipt(self):
        fixture = self.fixture()
        with ThreadPoolExecutor(max_workers=6) as pool:
            attempts = list(pool.map(lambda _: self.request("POST", fixture), range(6)))
        self.assertEqual(sorted(status for status, _, _ in attempts), [200] * 5 + [201])
        self.assertEqual(len({data["receipt"] for _, data, _ in attempts}), 1)

    def test_reject_invalid_content(self):
        original_line = self.fixture()["lines"][0]
        for changes in [
            {"mode": "live"}, {"key": "invalid"}, {"scenario": "custom"}, {"scenario": []},
            {"email": "demo@example.invalid"}, {"notes": "fixture text"},
            {"lines": []}, {"lines": [{}]}, {"lines": [original_line, original_line]},
            {"lines": [{"id": "3x5-ft-uv-printer", "qty": 1, "role": "required"}]},
            {"lines": [{"id": "mimaki-ts100-160", "qty": 1, "role": "required"}]},
            {"lines": [dict(original_line, qty=True)]}, {"lines": [dict(original_line, qty=100)]},
            {"lines": [dict(original_line, role=[])]}, {"lines": [dict(original_line, notes="fixture text")]},
        ]:
            with self.subTest(changes=changes):
                fixture = {**self.fixture(), **changes}
                self.assertEqual(self.request("POST", fixture)[:2], (400, {"error": "invalid_enquiry"}))
                with closing(sqlite3.connect(self.database)) as db:
                    stored = db.execute("SELECT 1 FROM preview_intake WHERE request_key = ?", (fixture["key"],)).fetchone()
                self.assertIsNone(stored)
        for body in [
            b"{", b"null", b"[]", b"true", b'{"mode":"demo","mode":"live"}',
            b'{"qty":NaN}', b"[" * 1200 + b"]" * 1200,
        ]:
            self.assertEqual(self.request("POST", body)[0], 400)
        self.assertEqual(self.request("POST", b" " * 8193)[0], 413)
        self.assertEqual(self.request("POST", self.fixture(), headers={"Content-Type": "text/plain"})[0], 400)

    def test_demo_line_limit(self):
        ids = sorted(display_model_ids(SCRIPT.parent.parent / "js/platform-catalogue.js"))[:9]
        fixture = self.fixture()
        lines = [{"id": ident, "qty": 1, "role": "alternative"} for ident in ids]
        self.assertEqual(self.request("POST", {**fixture, "lines": lines})[0], 400)
        fixture["lines"] = lines[:8]
        self.assertEqual(self.request("POST", fixture)[0], 201)

    def test_origin_and_host_restrictions(self):
        for headers in [
            {"Origin": "https://example.invalid"},
            {"Origin": None},
            {"Origin": "null"},
            {"Host": f"example.invalid:{self.port}"},
        ]:
            with self.subTest(headers=headers):
                self.assertEqual(self.request("POST", self.fixture(), headers=headers)[0], 403)
        self.assertEqual(self.request("GET", headers={"Origin": None})[0], 200)
        self.assertEqual(self.request("GET", headers={"Origin": f"http://localhost:{self.port}"})[0], 403)
        self.assertEqual(self.request("POST", self.fixture(), path=API_PATH + "?anything")[0], 404)

    def test_declines_database_inside_workspace(self):
        root = SCRIPT.parent.parent
        forbidden = root / "test-intake-must-not-be-created.sqlite3"
        self.assertFalse(forbidden.exists())
        rejected = subprocess.run(
            [sys.executable, "-B", str(SCRIPT), "--demo-intake", "--demo-db", str(forbidden)],
            capture_output=True, text=True, encoding="utf-8", timeout=6,
        )
        self.assertEqual(rejected.returncode, 2)
        self.assertIn("must be outside the project directory", rejected.stderr)
        self.assertFalse(forbidden.exists())

    def test_routes_synthetic_scenarios_to_private_operator_queue(self):
        for scenario, desk in DESKS.items():
            fixture = {**self.fixture(), "scenario": scenario}
            status, body, _ = self.request("POST", fixture)
            self.assertEqual(status, 201)
            output = self.operator("list", "--desk", desk, "--status", "queued")
            selected = next(entry for entry in output["receipts"] if entry["receipt"] == body["receipt"])
            self.assertEqual((selected["desk"], selected["status"]), (desk, "queued"))
            self.assertNotIn("request_key", selected)
            self.assertNotIn("synthetic_data", selected)
        for path in ("/api/preview-intake/list", "/api/preview-intake/admin", "/scripts/manage-veekay-intake.py"):
            self.assertEqual(self.request("GET", path=path)[0], 404)

    def test_retention_preview_transitions_and_explicit_synthetic_prune(self):
        status, body, _ = self.request("POST", self.fixture())
        self.assertEqual(status, 201)
        receipt = body["receipt"]
        self.assertIn("cannot move", self.operator("transition", receipt, "resolved", ok=False))
        self.assertEqual(self.operator("transition", receipt, "failed")["status"], "failed")
        expected = self.operator("list", "--status", "failed")["receipts"]
        event = next(entry for entry in expected if entry["receipt"] == receipt)
        self.assertEqual(event["last_error"], "demo_desk_unavailable")
        self.assertEqual(self.operator("transition", receipt, "queued")["status"], "queued")
        self.assertEqual(self.operator("transition", receipt, "assigned")["status"], "assigned")
        self.assertEqual(self.operator("transition", receipt, "resolved")["status"], "resolved")

        other_receipt = self.request("POST", self.fixture())[1]["receipt"]
        self.operator("transition", other_receipt, "failed")
        with closing(sqlite3.connect(self.database)) as db, db:
            db.execute("""
                UPDATE preview_spool SET updated_at = '2010-01-01 00:00:00'
                WHERE request_key IN (SELECT request_key FROM preview_intake WHERE receipt IN (?, ?))
            """, (receipt, other_receipt))
        report = self.operator("retention", "--days", 30)
        self.assertEqual(report, {"synthetic_only": True, "days": 30, "eligible_resolved": 1, "pruned": 0})
        pruned = self.operator("retention", "--days", 30, "--prune-synthetic")
        self.assertEqual(pruned["pruned"], 1)
        with closing(sqlite3.connect(self.database)) as db:
            self.assertIsNone(db.execute("SELECT 1 FROM preview_intake WHERE receipt = ?", (receipt,)).fetchone())
            self.assertIsNotNone(db.execute("SELECT 1 FROM preview_intake WHERE receipt = ?", (other_receipt,)).fetchone())
            self.assertFalse(db.execute("PRAGMA foreign_key_check").fetchall())

    def test_queue_health_surfaces_failed_and_stale_without_identifiers(self):
        path = self.directory / "health" / "demo.sqlite3"
        with preview("--demo-intake", "--demo-db", str(path)) as port:
            empty = self.operator("health", database=path)
            self.assertFalse(empty["attention_required"])
            self.assertEqual(set(empty["desks"]), set(DESKS.values()))
            self.assertTrue(all(desk["oldest_open_minutes"] is None for desk in empty["desks"].values()))
            sheet = self.request("POST", self.fixture(), port=port)[1]["receipt"]
            textile = self.request("POST", {**self.fixture(), "scenario": "textile"}, port=port)[1]["receipt"]
            healthy = self.operator("health", "--stale-minutes", 60, database=path)
            self.assertFalse(healthy["attention_required"])
            self.assertEqual(healthy["desks"]["demo-sheet-desk"]["queued"], 1)
            self.operator("transition", textile, "failed", database=path)
            failed = self.operator("health", "--stale-minutes", 60, database=path)
            self.assertTrue(failed["attention_required"])
            self.assertEqual(failed["desks"]["demo-textile-desk"]["failed"], 1)
            for state in ("queued", "assigned", "resolved"):
                self.operator("transition", textile, state, database=path)
            with closing(sqlite3.connect(path)) as db, db:
                db.execute("UPDATE preview_intake SET recorded_at = datetime('now', '-90 minutes') WHERE receipt = ?",
                           (sheet,))
            stale = self.operator("health", "--stale-minutes", 60, database=path)
            self.assertTrue(stale["attention_required"])
            self.assertGreaterEqual(stale["desks"]["demo-sheet-desk"]["oldest_open_minutes"], 90)
            self.assertEqual(stale["desks"]["demo-textile-desk"]["resolved"], 1)
            self.assertIsNone(stale["desks"]["demo-textile-desk"]["oldest_open_minutes"])
            self.assertNotIn(sheet, json.dumps(stale))
            self.assertNotIn(textile, json.dumps(stale))
            self.assertIn("between 1 and 10080", self.operator("health", "--stale-minutes", 0, database=path, ok=False))
            self.assertEqual(self.request("GET", path="/api/preview-intake/health", port=port)[0], 404)

    def test_online_backup_restore_branch_and_safe_access(self):
        fixture = self.fixture()
        receipt = self.request("POST", fixture)[1]["receipt"]
        self.operator("transition", receipt, "assigned")
        backup = self.directory / "archive" / "save.sqlite3"
        restored = self.directory / "restored" / "alternate.sqlite3"
        self.assertEqual(self.operator("backup", backup)["action"], "backup")
        original_backup = backup.read_bytes()
        self.operator("transition", receipt, "resolved")
        self.assertEqual(self.operator("restore", backup, restored)["action"], "restore")
        self.assertEqual(backup.read_bytes(), original_backup)
        self.assertIn("Existing files are preserved", self.operator("restore", backup, self.database, ok=False))
        restored_receipts = self.operator("list", "--status", "assigned", database=restored)["receipts"]
        self.assertIn(receipt, {entry["receipt"] for entry in restored_receipts})
        live_receipts = self.operator("list", "--status", "resolved")["receipts"]
        self.assertIn(receipt, {entry["receipt"] for entry in live_receipts})
        with preview("--demo-intake", "--demo-db", str(restored)) as alternate:
            status, reply, _ = self.request("POST", fixture, port=alternate)
            self.assertEqual((status, reply["receipt"], reply["reused"]), (200, receipt, True))
        unrelated = backup.with_name("unrelated.sqlite3")
        descriptor = os.open(unrelated, os.O_CREAT | os.O_EXCL, 0o600)
        os.close(descriptor)
        with closing(sqlite3.connect(unrelated)) as db, db:
            db.execute("CREATE TABLE test_only_fixture (marker TEXT)")
        rejected = restored.with_name("must-not-exist.sqlite3")
        self.assertIn("not a supported synthetic", self.operator("restore", unrelated, rejected, ok=False))
        self.assertFalse(rejected.exists())

        exposed = self.directory / "shared-folder"
        exposed.mkdir(mode=0o755)
        if os.name != "nt":
            exposed.chmod(0o755)
        self.assertIn("private synthetic queue", self.operator("backup", exposed / "rejected.sqlite3", ok=False))

    def test_queue_write_failure_retries_without_a_partial_receipt(self):
        path = self.directory / "fault" / "demo.sqlite3"
        fixture = self.fixture()
        with preview("--demo-intake", "--demo-db", str(path)) as port:
            with closing(sqlite3.connect(path)) as db, db:
                db.execute("""
                    CREATE TRIGGER fixture_failure BEFORE INSERT ON preview_spool
                    BEGIN SELECT RAISE(ABORT, 'synthetic spool failure'); END
                """)
            self.assertEqual(self.request("POST", fixture, port=port)[:2],
                             (503, {"error": "preview_storage_unavailable"}))
            with closing(sqlite3.connect(path)) as db, db:
                self.assertEqual(db.execute("SELECT COUNT(*) FROM preview_intake").fetchone(), (0,))
                self.assertEqual(db.execute("SELECT COUNT(*) FROM preview_spool").fetchone(), (0,))
                db.execute("DROP TRIGGER fixture_failure")
            self.assertEqual(self.request("POST", fixture, port=port)[0], 201)
            self.assertEqual(self.request("POST", fixture, port=port)[0], 200)

    def test_legacy_synthetic_store_migration(self):
        root = SCRIPT.parent.parent
        path = safe_path(self.directory / "legacy" / "demo.sqlite3", root, create_directory=True)
        descriptor = os.open(path, os.O_CREAT | os.O_EXCL, 0o600)
        os.close(descriptor)
        fixture = self.fixture()
        receipt = "VK-DEMO-5555555555555555"
        with closing(sqlite3.connect(path)) as db, db:
            db.execute(INTAKE_SQL.replace("CREATE TABLE", "CREATE TABLE IF NOT EXISTS"))
            db.execute("INSERT INTO preview_intake (request_key, synthetic_data, receipt) VALUES (?, ?, ?)",
                       (fixture["key"], serialize_request(fixture), receipt))
        with preview("--demo-intake", "--demo-db", str(path)) as port:
            self.assertEqual(self.request("POST", fixture, port=port)[:2],
                             (200, {"receipt": receipt, "status": "stored_locally", "reused": True}))
            self.assertEqual(self.operator("list", database=path)["receipts"][0]["desk"], "demo-sheet-desk")

    def test_bounded_post_rate_preserves_synthetic_queue(self):
        path = self.directory / "rate" / "demo.sqlite3"
        fixture = self.fixture()
        with preview("--demo-intake", "--demo-db", str(path)) as port:
            self.assertEqual(self.request("POST", fixture, port=port)[0], 201)
            for _ in range(119):
                self.assertEqual(self.request("POST", fixture, port=port)[0], 200)
            status, body, headers = self.request("POST", fixture, port=port)
            self.assertEqual((status, body, headers["Retry-After"]), (429, {"error": "preview_busy"}, "60"))
            self.assertEqual(self.request("GET", port=port)[:2], (200, {"enabled": True}))


if __name__ == "__main__":
    unittest.main(verbosity=2)
