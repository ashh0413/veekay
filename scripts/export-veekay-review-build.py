"""Copy a noindex static candidate with only public-page dependencies and approved images."""

import argparse
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import shutil
from urllib.parse import urljoin, urlsplit

from veekay_media_preview import is_public_file, load_approved_paths


ROOT = Path(__file__).resolve().parent.parent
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
    for name in sorted(selected | approved):
        relative = Path(name)
        target = ROOT / relative
        if (not target.is_file() or not target.resolve().is_relative_to(ROOT)
                or not is_public_file(relative, approved)
                or relative.parts[0] not in {"css", "js", "assets"} and name not in pages):
            raise ValueError(f"Review build dependency is missing or outside the public allowlist: {name}")
        yield relative


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="New output directory outside the repository")
    args = parser.parse_args()
    output = args.output.resolve()
    if output.exists() or output.is_relative_to(ROOT):
        parser.error("Choose a new output directory outside the repository.")
    files = list(release_files())
    output.mkdir(parents=True)
    for name in files:
        destination = output / name
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ROOT / name, destination)
    print(f"Exported {len(files)} files to {output}")


if __name__ == "__main__":
    main()
