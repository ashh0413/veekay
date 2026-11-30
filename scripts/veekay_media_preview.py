"""Access to explicitly opted-in, unpublished image-review derivatives."""

import json
from pathlib import Path
import re


PREFIX = "/__veekay-assets/"
IMAGE_NAME = re.compile(r"p7[a-z0-9]+-[a-f0-9]{32}-[0-9]{2,4}\.webp")
SCRIPT_TAG = b'<script src="/__veekay-assets/manifest.js" defer></script>\n'


def load_approved_paths(root):
    policy = json.loads((root / "content" / "veekay-media-review.json").read_text(encoding="utf-8"))
    module = (root / "js" / "veekay-approved-media.js").read_text(encoding="utf-8")
    data = json.loads(module.removeprefix("window.VEEKAY_APPROVED_MEDIA = ").strip().removesuffix(";"))
    return set(policy["approved_product_images"]) | {
        variant["src"].removeprefix("/") for images in data["products"].values()
        for image in images for variant in image["variants"]
    }


def is_public_file(relative, approvals):
    parts = relative.parts
    if parts[:2] != ("assets", "img"):
        return True
    name = relative.as_posix()
    if name in approvals:
        return True
    if len(parts) == 3:
        return parts[2] == "logo.png" or parts[2].startswith("veekay-print-")
    if parts[2] == "responsive":
        return len(parts) == 4 and parts[3].startswith("veekay-print-")
    return False


class ReviewMedia:
    def __init__(self, root, manifest):
        private = (root / "knowledge" / "veekay" / "phase7-media").resolve()
        if not Path(manifest).is_file():
            raise ValueError("Build the Phase 7 image manifest before starting image review.")
        data = json.loads(Path(manifest).read_text(encoding="utf-8"))
        self.files = {}
        for filename, local in data["files"].items():
            target = (root / local).resolve()
            if not IMAGE_NAME.fullmatch(filename) or target != private / "optimized" / filename or not target.is_file():
                raise ValueError(f"Invalid image-review file: {filename}")
            self.files[filename] = target
        self.json = json.dumps({"products": data["products"]}, separators=(",", ":"), ensure_ascii=True).encode("ascii")
        self.script = b"window.VEEKAY_MEDIA_REVIEW = " + self.json + b";\n"

    @staticmethod
    def may_serve(headers, port):
        host = headers.get_all("Host", [])
        if host not in [[f"127.0.0.1:{port}"], [f"localhost:{port}"]]:
            return False
        origin = headers.get_all("Origin", [])
        return (not origin or origin == [f"http://{host[0]}"]) and headers.get("Sec-Fetch-Site") not in {"cross-site", "same-site"}

    @staticmethod
    def with_manifest(markup):
        needs_photos = any(token in markup for token in (b'data-product-media=', b'id="catalog-grid"', b'id="machine-detail"'))
        return markup.replace(b"<head>", b"<head>\n  " + SCRIPT_TAG, 1) if needs_photos else markup
