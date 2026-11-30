"""Store and operate the synthetic Veekay preview queue on this computer."""

from contextlib import closing
from datetime import datetime
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
import stat
import subprocess
from tempfile import gettempdir, mkstemp
import time

from veekay_intake_validation import validate_demo_payload


DEFAULT_DEMO_DB = Path(gettempdir()) / "veekay-demo-private" / "preview-intake.sqlite3"
APP_ID = 0x564B444D
SCHEMA_VERSION = 1
DESKS = {
    "sheet-signage": "demo-sheet-desk",
    "roll-graphics": "demo-roll-desk",
    "textile": "demo-textile-desk",
    "equipment": "demo-equipment-desk",
}
TRANSITIONS = {
    "queued": ("assigned", "failed"),
    "assigned": ("resolved", "failed"),
    "failed": ("queued",),
    "resolved": (),
}
FAILURE_CODE = "demo_desk_unavailable"
RECEIPT_PATTERN = re.compile(r"VK-DEMO-[0-9A-F]{16}\Z")
INTAKE_SQL = """
    CREATE TABLE preview_intake (
        request_key TEXT PRIMARY KEY,
        synthetic_data TEXT NOT NULL,
        receipt TEXT NOT NULL UNIQUE,
        recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
"""
SPOOL_SQL = """
    CREATE TABLE preview_spool (
        request_key TEXT PRIMARY KEY NOT NULL REFERENCES preview_intake(request_key) ON DELETE CASCADE,
        desk TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'assigned', 'failed', 'resolved')),
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        retries INTEGER NOT NULL DEFAULT 0 CHECK (retries >= 0),
        last_error TEXT NOT NULL DEFAULT ''
    )
"""


class IntakeConflict(Exception):
    """An idempotency key already refers to different request data."""


def check_windows_acl(directory, file, create):
    # Python chmod leaves Windows DACLs inherited. Protect only a directory we just created.
    security = r"""
$ErrorActionPreference = 'Stop'
$directory = $env:VEEKAY_DEMO_ACL_DIRECTORY
$file = $env:VEEKAY_DEMO_ACL_FILE
$user = [Security.Principal.WindowsIdentity]::GetCurrent().User
$allowed = @($user.Value, 'S-1-5-18', 'S-1-5-32-544')
if ($env:VEEKAY_DEMO_ACL_CREATE -eq '1') {
  $acl = [IO.Directory]::GetAccessControl($directory, 'Access')
  $acl.SetAccessRuleProtection($true, $false)
  foreach ($rule in @($acl.GetAccessRules($true, $false, [Security.Principal.SecurityIdentifier]))) {
    $acl.RemoveAccessRuleSpecific($rule)
  }
  foreach ($sid in @($user.Value, 'S-1-5-18')) {
    $identity = [Security.Principal.SecurityIdentifier]::new($sid)
    $rule = [Security.AccessControl.FileSystemAccessRule]::new(
      $identity, 'FullControl', 'ContainerInherit, ObjectInherit', 'None', 'Allow'
    )
    $acl.AddAccessRule($rule)
  }
  [IO.Directory]::SetAccessControl($directory, $acl)
}
$paths = @($directory)
if ($file) { $paths += $file }
foreach ($path in $paths) {
  $acl = if ($path -eq $directory) { [IO.Directory]::GetAccessControl($path, 'Access') }
         else { [IO.File]::GetAccessControl($path, 'Access') }
  if ($path -eq $directory -and -not $acl.AreAccessRulesProtected) { exit 1 }
  $rules = @($acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]))
  if ($user.Value -notin @($rules.IdentityReference.Value)) { exit 1 }
  foreach ($rule in $rules) {
    if ($rule.AccessControlType -eq 'Allow' -and $rule.IdentityReference.Value -notin $allowed) { exit 1 }
  }
}
"""
    try:
        result = subprocess.run(
            ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", security],
            env={
                **os.environ,
                "VEEKAY_DEMO_ACL_DIRECTORY": str(directory),
                "VEEKAY_DEMO_ACL_FILE": str(file) if file else "",
                "VEEKAY_DEMO_ACL_CREATE": "1" if create else "0",
            },
            capture_output=True, timeout=12, check=False,
        )
    except subprocess.TimeoutExpired as error:
        raise OSError("The Windows directory access check timed out") from error
    if result.returncode:
        raise ValueError("Use a private synthetic queue directory or select a new dedicated directory")


def safe_path(path, project_root, *, create_directory=False):
    path = Path(path).resolve()
    if path.is_relative_to(project_root):
        raise ValueError("The synthetic intake database must be outside the project directory")
    if os.name == "nt" and (path.drive.startswith("\\\\") or any(":" in part for part in path.parts[1:])):
        raise ValueError("The synthetic queue requires a regular local filesystem path")
    directory = path.parent
    created = False
    if create_directory and not directory.exists():
        directory.mkdir(mode=0o700, parents=True)
        created = True
    if not directory.is_dir() or (path.exists() and not path.is_file()):
        raise ValueError("Use a database file in a private synthetic queue directory")
    file = path if path.exists() else None
    if os.name == "nt":
        check_windows_acl(directory, file, created)
    else:
        for item in (directory, file):
            if item is None:
                continue
            info = item.stat()
            if info.st_uid != os.geteuid() or stat.S_IMODE(info.st_mode) & 0o077:
                raise ValueError("Use a private synthetic queue directory or select a new dedicated directory")
    return path


def connection(path, *, readonly=False):
    db = sqlite3.connect(path.as_uri() + ("?mode=ro" if readonly else "?mode=rw"), uri=True, timeout=4)
    db.execute("PRAGMA foreign_keys = ON")
    return db


def schema_objects(db):
    return set(db.execute("SELECT name, type FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*'"))


def schema_matches(db, table, expected):
    actual = db.execute("SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = ?", (table,)).fetchone()
    return actual is not None and re.sub(r"\s+", "", actual[0]).casefold() == re.sub(r"\s+", "", expected).casefold()


def serialize_request(request):
    return json.dumps(
        {"scenario": request["scenario"], "lines": request["lines"]},
        sort_keys=True, separators=(",", ":"), ensure_ascii=True,
    )


def validated_synthetic_data(key, serialized):
    data = json.loads(serialized)
    if type(data) is not dict or data.keys() != {"scenario", "lines"} or type(data["lines"]) is not list:
        raise ValueError("The database contains a non-synthetic record")
    ids = {
        line["id"] for line in data["lines"]
        if type(line) is dict and type(line.get("id")) is str
    }
    request = validate_demo_payload({"key": key, "mode": "demo", **data}, ids)
    if serialize_request(request) != serialized:
        raise ValueError("The database contains a noncanonical synthetic record")
    return request


def verify_database(db):
    if (db.execute("PRAGMA application_id").fetchone()[0] != APP_ID
            or db.execute("PRAGMA user_version").fetchone()[0] != SCHEMA_VERSION
            or schema_objects(db) != {("preview_intake", "table"), ("preview_spool", "table")}
            or not schema_matches(db, "preview_intake", INTAKE_SQL)
            or not schema_matches(db, "preview_spool", SPOOL_SQL)):
        raise ValueError("The file is not a supported synthetic intake database")
    if db.execute("PRAGMA quick_check").fetchall() != [("ok",)] or db.execute("PRAGMA foreign_key_check").fetchone():
        raise ValueError("Synthetic database integrity check failed")
    if db.execute("SELECT request_key FROM preview_spool EXCEPT SELECT request_key FROM preview_intake").fetchone():
        raise ValueError("The synthetic queue contains an orphaned spool row")
    rows = db.execute("""
        SELECT i.request_key, i.synthetic_data, i.receipt, i.recorded_at,
               s.desk, s.status, s.updated_at, s.retries, s.last_error
        FROM preview_intake i LEFT JOIN preview_spool s USING (request_key)
    """)
    for key, data, receipt, created, desk, status, updated, retries, error in rows:
        request = validated_synthetic_data(key, data)
        if (type(receipt) is not str or not RECEIPT_PATTERN.fullmatch(receipt)
                or desk != DESKS[request["scenario"]] or status not in TRANSITIONS
                or type(retries) is not int or retries < 0
                or error != (FAILURE_CODE if status == "failed" else "")):
            raise ValueError("Synthetic queue values did not pass verification")
        for value in (created, updated):
            if (type(value) is not str
                    or datetime.strptime(value, "%Y-%m-%d %H:%M:%S").strftime("%Y-%m-%d %H:%M:%S") != value):
                raise ValueError("Synthetic queue timestamps did not pass verification")


def copy_database(source, destination, project_root):
    source = safe_path(source, project_root)
    destination = safe_path(destination, project_root, create_directory=True)
    if destination.exists():
        raise ValueError("Choose a new destination. Existing files are preserved")
    descriptor, name = mkstemp(dir=destination.parent, suffix=".sqlite3")
    os.close(descriptor)
    temporary = Path(name)
    deadline = time.monotonic() + 12

    def check_deadline(*_):
        if time.monotonic() >= deadline:
            raise TimeoutError("The synthetic backup exceeded its local time limit")

    try:
        with closing(connection(source, readonly=True)) as live, closing(connection(temporary)) as snapshot:
            verify_database(live)
            live.backup(snapshot, pages=128, progress=check_deadline, sleep=0.05)
            verify_database(snapshot)
        # A same-directory hard link publishes only a verified copy and fails if the name now exists.
        os.link(temporary, destination)
    finally:
        temporary.unlink(missing_ok=True)
    return destination


class OperatorQueue:
    def __init__(self, path, project_root):
        self.path = safe_path(path, project_root)
        with closing(connection(self.path, readonly=True)) as db:
            verify_database(db)

    def entries(self, status, desk, limit):
        with closing(connection(self.path, readonly=True)) as db:
            db.row_factory = sqlite3.Row
            return [dict(row) for row in db.execute("""
                SELECT i.receipt, i.recorded_at, s.desk, s.status, s.updated_at, s.retries, s.last_error
                FROM preview_intake i JOIN preview_spool s USING (request_key)
                WHERE (s.status = ? OR ? IS NULL) AND (s.desk = ? OR ? IS NULL)
                ORDER BY s.updated_at DESC, i.receipt LIMIT ?
            """, (status, status, desk, desk, limit))]

    def health(self, stale_minutes):
        desks = {
            desk: {**dict.fromkeys(TRANSITIONS, 0), "oldest_open_minutes": None}
            for desk in sorted(DESKS.values())
        }
        with closing(connection(self.path, readonly=True)) as db:
            rows = db.execute("""
                SELECT s.desk, s.status, COUNT(*),
                       MAX(0, (strftime('%s', 'now') - strftime('%s', MIN(i.recorded_at))) / 60)
                FROM preview_spool s JOIN preview_intake i USING (request_key)
                GROUP BY s.desk, s.status
            """).fetchall()
        for desk, status, count, age in rows:
            summary = desks[desk]
            summary[status] = count
            if status != "resolved":
                summary["oldest_open_minutes"] = max(summary["oldest_open_minutes"] or 0, age)
        return {
            "synthetic_only": True,
            "stale_minutes": stale_minutes,
            "attention_required": any(
                row["failed"] or (row["oldest_open_minutes"] or 0) >= stale_minutes
                for row in desks.values()
            ),
            "desks": desks,
        }

    def transition(self, receipt, status):
        if not RECEIPT_PATTERN.fullmatch(receipt):
            raise ValueError("Enter a valid synthetic receipt")
        with closing(connection(self.path)) as db, db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("""
                SELECT s.request_key, s.status
                FROM preview_spool s JOIN preview_intake i USING (request_key)
                WHERE i.receipt = ?
            """, (receipt,)).fetchone()
            if row is None:
                raise ValueError("The synthetic receipt could not be found")
            key, old_status = row
            if status not in TRANSITIONS[old_status]:
                raise ValueError(f"The synthetic queue cannot move from {old_status} to {status}")
            db.execute("""
                UPDATE preview_spool
                SET status = ?, updated_at = CURRENT_TIMESTAMP, retries = retries + ?, last_error = ?
                WHERE request_key = ?
            """, (status, int(old_status == "failed"), FAILURE_CODE if status == "failed" else "", key))
        return {"receipt": receipt, "previous": old_status, "status": status}

    def retention(self, days, prune=False):
        if type(days) is not int or not 1 <= days <= 3650:
            raise ValueError("retention days must be an integer between 1 and 3650")
        eligible = "SELECT request_key FROM preview_spool WHERE status = 'resolved' AND updated_at < ?"
        with closing(connection(self.path, readonly=not prune)) as db, db:
            if prune:
                db.execute("BEGIN IMMEDIATE")
            cutoff = db.execute("SELECT datetime('now', ?)", (f"-{days} days",)).fetchone()
            count = db.execute(f"SELECT COUNT(*) FROM ({eligible})", cutoff).fetchone()[0]
            if prune:
                db.execute(f"DELETE FROM preview_intake WHERE request_key IN ({eligible})", cutoff)
        return {"synthetic_only": True, "days": days, "eligible_resolved": count, "pruned": count if prune else 0}


def display_model_ids(catalogue_path):
    source = catalogue_path.read_text(encoding="utf-8")
    decoder = json.JSONDecoder()
    identifiers = set()
    for collection in ("VEEKAY_PRODUCTS", "MARKET_PRODUCTS"):
        _, separator, tail = source.partition(f"const {collection} = Object.freeze(")
        if not separator:
            raise ValueError(f"Build the preview catalogue before enabling test intake ({collection} missing)")
        products, _ = decoder.raw_decode(tail.lstrip())
        identifiers.update(product["id"] for product in products)
    identifiers.discard("mimaki-ts100-160")
    if not identifiers:
        raise ValueError("The preview catalogue has no equipment references")
    return frozenset(identifiers)


class DemoStore:
    def __init__(self, path, project_root, catalogue_path):
        self.path = safe_path(path, project_root, create_directory=True)
        self.allowed_ids = display_model_ids(catalogue_path)
        try:
            descriptor = os.open(self.path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        except FileExistsError:
            pass
        else:
            os.close(descriptor)
        with closing(connection(self.path)) as db, db:
            db.execute("BEGIN IMMEDIATE")
            app_id = db.execute("PRAGMA application_id").fetchone()[0]
            if not app_id and db.execute("PRAGMA user_version").fetchone()[0] == 0:
                objects = schema_objects(db)
                if not objects:
                    db.execute(INTAKE_SQL)
                elif objects != {("preview_intake", "table")} or not schema_matches(db, "preview_intake", INTAKE_SQL):
                    raise ValueError("The file is not a supported synthetic intake database")
                db.execute(SPOOL_SQL)
                for key, serialized in db.execute("SELECT request_key, synthetic_data FROM preview_intake"):
                    request = validated_synthetic_data(key, serialized)
                    db.execute("INSERT INTO preview_spool (request_key, desk) VALUES (?, ?)",
                               (key, DESKS[request["scenario"]]))
                db.execute(f"PRAGMA application_id = {APP_ID}")
                db.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")
            verify_database(db)

    def save(self, payload):
        request = validate_demo_payload(payload, self.allowed_ids)
        key = request["key"]
        data = serialize_request(request)
        with closing(connection(self.path)) as db, db:
            db.execute("BEGIN IMMEDIATE")
            stored = db.execute(
                """SELECT i.synthetic_data, i.receipt, s.desk
                   FROM preview_intake i LEFT JOIN preview_spool s USING (request_key) WHERE i.request_key = ?""",
                (key,),
            ).fetchone()
            if stored:
                old_data, receipt, desk = stored
                if old_data != data:
                    raise IntakeConflict()
                if desk != DESKS[request["scenario"]]:
                    raise sqlite3.DatabaseError("Synthetic routing is unavailable")
                return receipt, True
            receipt = "VK-DEMO-" + secrets.token_hex(8).upper()
            db.execute(
                "INSERT INTO preview_intake (request_key, synthetic_data, receipt) VALUES (?, ?, ?)",
                (key, data, receipt),
            )
            db.execute("INSERT INTO preview_spool (request_key, desk) VALUES (?, ?)",
                       (key, DESKS[request["scenario"]]))
            return receipt, False
