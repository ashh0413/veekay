"""Copy a noindex static candidate with only public-page dependencies and approved images."""

import argparse
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import shutil
from urllib.parse import urljoin, urlsplit

from veekay_media_preview import is_public_file, load_approved_paths


ROOT = Path(__file__).resolve().parent.parent
VERCEL_OUTPUT = ROOT / "dist"
PUBLIC_ASSET_TYPES = {
    "css": {".css", ".woff2"},
    "js": {".js"},
    "assets": {".avif", ".jpg", ".jpeg", ".png", ".svg", ".webp"},
}
PRIVATE_SCRIPTS = {"js/catalogue.js", "js/catalogue-market.js"}
FONT_LICENSE = "css/fonts/OFL-DM-Sans.txt"
AUDIT = Path(__file__).with_name("audit-veekay-release.py")
spec = spec_from_file_location("veekay_release_audit", AUDIT)
audit = module_from_spec(spec)
spec.loader.exec_module(audit)


def release_files():
    pages = set(audit.public_paths())
    selected = set(pages)
    approved = load_approved_paths(ROOT)
    for path in sorted(pages):
        page = audit.Page()
        page.feed((ROOT / path).read_text(encoding="utf-8"))
        if "noindex" not in page.meta.get("robots", "").casefold():
            raise ValueError("Keep noindex on the review build: " + path)
        for reference in page.links:
            url = urlsplit(urljoin("http://127.0.0.1/" + path, reference))
            if url.netloc == "127.0.0.1":
                selected.add(audit.local_target(url.path))
    if "css/showcase.css" in selected:
        selected.update(("css/fonts/dm-sans-latin.woff2", "css/fonts/dm-sans-latin-ext.woff2",
                         FONT_LICENSE))
    for name in sorted(selected | approved):
        relative = Path(name)
        target = ROOT / relative
        asset_type_allowed = relative.suffix in PUBLIC_ASSET_TYPES.get(relative.parts[0], ())
        if (not target.is_file() or not target.resolve().is_relative_to(ROOT)
                or not is_public_file(relative, approved)
                or name in PRIVATE_SCRIPTS
                or not (name in pages or name == FONT_LICENSE or asset_type_allowed)):
            raise ValueError(f"Review build dependency is missing or outside the public allowlist: {name}")
        yield relative


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", nargs="?", type=Path, help="New output directory outside the repository")
    parser.add_argument("--vercel", action="store_true", help="Write the Vercel static output to a fresh dist directory")
    args = parser.parse_args()
    if args.vercel == (args.output is not None):
        parser.error("Provide either a new external output directory or --vercel.")
    output = VERCEL_OUTPUT if args.vercel else args.output.resolve()
    if output.exists() or output.is_symlink() or (not args.vercel and output.is_relative_to(ROOT)):
        parser.error("Choose a fresh output directory. Only --vercel may write to dist inside the repository.")
    files = list(release_files())
    output.mkdir(parents=True)
    for name in files:
        destination = output / name
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ROOT / name, destination)
    print(f"Exported {len(files)} files to {output}")


if __name__ == "__main__":
    main()
