"""Serve the local Veekay preview and optional synthetic intake."""

import argparse
from collections import deque
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import io
import json
from pathlib import Path, PurePosixPath
import re
import sqlite3
from threading import BoundedSemaphore, Lock
from time import monotonic
from urllib.parse import unquote, urlsplit

from veekay_demo_store import DEFAULT_DEMO_DB, DemoStore, IntakeConflict
from veekay_media_preview import PREFIX as MEDIA_PATH, ReviewMedia, is_public_file, load_approved_paths

ROOT = Path(__file__).resolve().parent.parent
LEGACY_PATHS = json.loads((ROOT / "content/veekay-legacy-paths.json").read_text(encoding="utf-8"))
PAGES = {"index.html", "about.html", "products.html", "catalogue.html", "machine.html", "contact.html", "enquiry.html"}
PAGE_ROUTES = {"/" + Path(page).stem: page for page in PAGES if page != "index.html"}
PAGE_ROUTES["/home"] = "index.html"
PAGE_ALIASES = {"/" + page: route for route, page in PAGE_ROUTES.items()}
PAGE_ALIASES.update({"/product": "/products", "/products/": "/products", "/catalogue/": "/catalogue"})
ROUTES = {"printers", "applications", "resources", "support", "compare", "quote", "consumables"}
ASSETS = {"assets", "css", "js"}
AUTHORING_FILES = {"js/catalogue.js", "js/catalogue-market.js"}
API_PATH = "/api/preview-intake"
MAX_DEMO_REQUEST = 8192
MAX_ACTIVE_DEMO_POSTS = 12
MAX_DEMO_POSTS_PER_MINUTE = 120


def unique_json_object(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("Duplicate JSON member")
    return result


def reject_json_constant(_):
    raise ValueError("Invalid JSON constant")


class PreviewServer(ThreadingHTTPServer):
    # Cold image loads, including simultaneous desktop and mobile reviews,
    # can fill the default five-connection backlog before accept() runs.
    request_queue_size = 64

    def __init__(self, port, demo_store=None, media_review=None):
        self.demo_store = demo_store
        self.media_review = media_review
        self.approved_media = load_approved_paths(ROOT)
        self.demo_slots = BoundedSemaphore(MAX_ACTIVE_DEMO_POSTS)
        self.demo_window = deque()
        self.demo_lock = Lock()
        super().__init__(("127.0.0.1", port), PreviewHandler)

    def get_request(self):
        socket, address = super().get_request()
        socket.settimeout(5)
        return socket, address

    def reserve_demo_post(self):
        with self.demo_lock:
            now = monotonic()
            while self.demo_window and self.demo_window[0] <= now - 60:
                self.demo_window.popleft()
            if len(self.demo_window) >= MAX_DEMO_POSTS_PER_MINUTE:
                return 60
            if not self.demo_slots.acquire(blocking=False):
                return 1
            self.demo_window.append(now)
            return None


class PreviewHandler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map,
                      ".webp": "image/webp", ".avif": "image/avif", ".svg": "image/svg+xml",
                      ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
                      ".woff2": "font/woff2"}

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        self.send_header("X-Robots-Tag", "noindex, follow")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        if getattr(self, "_review_asset", False):
            self.send_header("Cache-Control", "private, max-age=600")
        else:
            self.send_header("Cache-Control", "no-store")
        if getattr(self, "_review_context", False):
            self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        super().end_headers()

    def log_request(self, code="-", size="-"):
        if getattr(self, "path", "").partition("?")[0] == API_PATH:
            self.log_message('"%s %s" %s %s', self.command, API_PATH, str(code), str(size))
        else:
            super().log_request(code, size)

    def send_json(self, status, payload, retry_after=None):
        body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        if retry_after is not None:
            self.send_header("Retry-After", str(retry_after))
        self.end_headers()
        self.wfile.write(body)

    def check_demo_access(self, require_origin):
        hosts = self.headers.get_all("Host", [])
        origins = self.headers.get_all("Origin", [])
        port = self.server.server_port
        if (self.client_address[0] != "127.0.0.1" or len(hosts) != 1
                or hosts[0] not in {f"127.0.0.1:{port}", f"localhost:{port}"}
                or ((origins or require_origin) and origins != [f"http://{hosts[0]}"])):
            self.send_json(HTTPStatus.FORBIDDEN, {"error": "preview_origin_required"})
            return False
        return True

    def do_GET(self):
        if self.path != API_PATH:
            super().do_GET()
            return
        if self.check_demo_access(require_origin=False):
            self.send_json(HTTPStatus.OK, {"enabled": self.server.demo_store is not None})

    def do_POST(self):
        if self.path != API_PATH:
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        if not self.check_demo_access(require_origin=True):
            return
        if self.server.demo_store is None:
            self.send_json(HTTPStatus.NOT_FOUND, {"error": "preview_intake_disabled"})
            return
        lengths = self.headers.get_all("Content-Length", [])
        if (
            self.headers.get("Transfer-Encoding") is not None
            or len(self.headers.get_all("Content-Type", [])) != 1
            or self.headers.get_content_type() != "application/json"
            or len(lengths) != 1
            or re.fullmatch(r"[0-9]{1,12}", lengths[0]) is None
        ):
            self.send_json(HTTPStatus.BAD_REQUEST, {"error": "invalid_enquiry"})
            return
        length = int(lengths[0])
        if length > MAX_DEMO_REQUEST:
            self.send_json(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, {"error": "request_too_large"})
            return
        retry_after = self.server.reserve_demo_post()
        if retry_after is not None:
            self.send_json(HTTPStatus.TOO_MANY_REQUESTS, {"error": "preview_busy"}, retry_after=retry_after)
            return
        try:
            self.save_demo_post(length)
        finally:
            self.server.demo_slots.release()

    def save_demo_post(self, length):
        try:
            body = self.rfile.read(length)
            if len(body) != length:
                raise ValueError("Incomplete request")
            request = json.loads(
                body.decode("utf-8"), object_pairs_hook=unique_json_object, parse_constant=reject_json_constant,
            )
            receipt, reused = self.server.demo_store.save(request)
        except TimeoutError:
            self.send_json(HTTPStatus.REQUEST_TIMEOUT, {"error": "preview_timed_out"})
            return
        except (ValueError, RecursionError):
            self.send_json(HTTPStatus.BAD_REQUEST, {"error": "invalid_enquiry"})
            return
        except IntakeConflict:
            self.send_json(HTTPStatus.CONFLICT, {"error": "request_key_conflict"})
            return
        except sqlite3.Error:
            self.send_json(HTTPStatus.SERVICE_UNAVAILABLE, {"error": "preview_storage_unavailable"})
            return
        self.send_json(
            HTTPStatus.OK if reused else HTTPStatus.CREATED,
            {"receipt": receipt, "status": "stored_locally", "reused": reused},
        )

    def send_head(self):
        request = urlsplit(self.path)
        self._review_asset = False
        self._review_context = False
        if request.path.startswith(MEDIA_PATH):
            return self.asset_review_head(request.path.removeprefix(MEDIA_PATH))
        path = unquote(request.path)
        parts = PurePosixPath(path).parts[1:]
        if "\\" in path or any(part.startswith(".") or ":" in part or part.endswith((" ", ".")) for part in parts):
            self.send_error(HTTPStatus.NOT_FOUND)
            return None
        clean_path = PAGE_ALIASES.get(path)
        if len(parts) > 1 and parts[0] in ROUTES and parts[-1] == "index.html":
            clean_path = path.removesuffix("index.html")
        legacy_destination = clean_path or LEGACY_PATHS.get(request.path.removesuffix("/"))
        if legacy_destination:
            self.send_response(HTTPStatus.PERMANENT_REDIRECT if clean_path else HTTPStatus.FOUND)
            self.send_header("Location", legacy_destination + ("?" + request.query if request.query else ""))
            self.send_header("Content-Length", "0")
            self.end_headers()
            return None
        if path in PAGE_ROUTES:
            parts = (PAGE_ROUTES[path],)
        target = (ROOT.joinpath(*parts)).resolve()
        if not target.is_relative_to(ROOT):
            self.send_error(HTTPStatus.NOT_FOUND)
            return None
        relative = target.relative_to(ROOT)
        if parts and relative.as_posix() != "/".join(parts):
            self.send_error(HTTPStatus.NOT_FOUND)
            return None
        parts = tuple(part.casefold() for part in relative.parts)
        allowed = (
            not parts
            or (len(parts) == 1 and parts[0] in PAGES)
            or (parts[0] in ROUTES and (target.is_dir() or target.name == "index.html"))
            or (parts[0] in ASSETS and target.is_file())
        )
        if not allowed or "/".join(parts) in AUTHORING_FILES or not is_public_file(relative, self.server.approved_media):
            self.send_error(HTTPStatus.NOT_FOUND)
            return None
        if target.is_dir() and not (target / "index.html").is_file():
            self.send_error(HTTPStatus.NOT_FOUND)
            return None
        review = self.server.media_review
        if path in PAGE_ROUTES or (review and (target.suffix == ".html" or target.is_dir() and request.path.endswith("/"))):
            if review and not review.may_serve(self.headers, self.server.server_port):
                self.send_error(HTTPStatus.FORBIDDEN)
                return None
            page = target / "index.html" if target.is_dir() else target
            self._review_context = bool(review)
            markup = page.read_bytes()
            return self.send_preview_bytes(review.with_manifest(markup) if review else markup, "text/html; charset=utf-8")
        return super().send_head()

    def send_preview_bytes(self, data, content_type):
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        return io.BytesIO(data)

    def asset_review_head(self, name):
        review = self.server.media_review
        if review is None:
            self.send_error(HTTPStatus.NOT_FOUND)
            return None
        if not review.may_serve(self.headers, self.server.server_port):
            self.send_error(HTTPStatus.FORBIDDEN)
            return None
        self._review_context = True
        if name == "manifest.json":
            return self.send_preview_bytes(review.json, "application/json; charset=utf-8")
        if name == "manifest.js":
            return self.send_preview_bytes(review.script, "text/javascript; charset=utf-8")
        target = review.files.get(name)
        if not target:
            self.send_error(HTTPStatus.NOT_FOUND)
            return None
        self._review_asset = True
        return self.send_preview_bytes(target.read_bytes(), "image/webp")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", default=4178, type=int)
    parser.add_argument("--demo-intake", action="store_true", help="Enable localhost storage of synthetic intake samples")
    parser.add_argument("--demo-db", type=Path, help="Synthetic SQLite path in a dedicated private directory outside the project")
    parser.add_argument("--image-review", action="store_true", help="Show exact-match unpublished images on the local preview only")
    parser.add_argument("--image-review-manifest", type=Path, default=ROOT / "knowledge/veekay/phase7-media/manifest.json",
                        help="Private Phase 7 manifest path")
    options = parser.parse_args()
    if options.demo_db and not options.demo_intake:
        parser.error("--demo-db requires --demo-intake")
    demo_store = None
    if options.demo_intake:
        try:
            demo_store = DemoStore(options.demo_db or DEFAULT_DEMO_DB, ROOT, ROOT / "js/platform-catalogue.js")
        except (ImportError, OSError, ValueError, sqlite3.Error, TimeoutError) as error:
            parser.error(str(error))
    media_review = None
    if options.image_review:
        try:
            media_review = ReviewMedia(ROOT, options.image_review_manifest)
        except (AssertionError, OSError, ValueError) as error:
            parser.error(str(error))
    with PreviewServer(options.port, demo_store, media_review) as server:
        print(f"Veekay local preview at http://127.0.0.1:{server.server_port}/", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
