"""Audit the complete local site and dry-run canonical and sitemap metadata."""

import argparse
from collections import Counter
from html.parser import HTMLParser
import json
from pathlib import Path
import re
from urllib.parse import unquote, urljoin, urlsplit
import xml.etree.ElementTree as ET

from veekay_release_metadata import build_release_index

ROOT = Path(__file__).resolve().parent.parent
TOP_PAGES = {"index.html", "about.html", "products.html", "machine.html", "contact.html", "enquiry.html"}
ROUTE_DIRS = ("applications", "compare", "consumables", "printers", "quote", "resources", "support")
STAGING = "http://127.0.0.1"
ALLOWED_ILLUSTRATIONS = ("assets/img/veekay-print-", "assets/img/responsive/veekay-print-")
HEADING_TAGS = {"h1", "h2", "h3", "h4", "h5", "h6"}
LEGACY_PATH = re.compile(r"(?:/[a-z0-9][a-z0-9-]*)+")


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.titles = []
        self.headings = []
        self.meta = {}
        self.links = []
        self.images = []
        self.ids = set()
        self.visible_text = []
        self.has_breadcrumb_nav = False
        self.schemas = []
        self.template_depth = 0
        self.current = None
        self.text = []

    def handle_starttag(self, tag, attributes):
        attr = dict(attributes)
        if attr.get("id"):
            self.ids.add(attr["id"])
        if tag == "nav" and attr.get("aria-label") == "Breadcrumb":
            self.has_breadcrumb_nav = True
        if tag == "template":
            self.template_depth += 1
        if ((tag in HEADING_TAGS and not self.template_depth) or tag == "title"
                or tag == "script" and attr.get("type") == "application/ld+json"):
            self.current, self.text = tag, []
        if tag == "meta" and attr.get("name"):
            self.meta[attr["name"]] = attr.get("content", "")
        if attr.get("href"):
            self.links.append(attr["href"])
        if attr.get("src"):
            self.links.append(attr["src"])
        if attr.get("srcset"):
            self.links.extend(candidate.strip().split()[0] for candidate in attr["srcset"].split(",") if candidate.strip())
        if tag == "img":
            self.images.append((attr.get("src"), attr.get("alt")))

    def handle_data(self, data):
        if self.current:
            self.text.append(data)
        if self.current not in {"title", "script"} and not self.template_depth:
            self.visible_text.append(data)

    def handle_endtag(self, tag):
        if tag == "template":
            self.template_depth -= 1
        if tag != self.current:
            return
        value = "".join(self.text).strip()
        if tag == "title":
            self.titles.append(value)
        elif tag in HEADING_TAGS:
            self.headings.append((int(tag[1]), value))
        elif tag == "script":
            self.schemas.append(json.loads(value))
        self.current = None


def public_paths():
    nested = {path.relative_to(ROOT).as_posix() for directory in ROUTE_DIRS
              for path in (ROOT / directory).rglob("index.html")}
    return sorted(TOP_PAGES | nested)


def find_broken_local_fragments(routes, fragments, ids) -> list[str]:
    legacy_hashes = {
        "uv",
        "textile",
        "solvent",
        "cnc",
        "sublimation",
        "labels",
        "consumables",
    }
    broken = set()
    for source, target, fragment in fragments:
        if not fragment or target not in routes:
            continue
        if target == "products.html" and fragment in legacy_hashes:
            continue
        target_ids = ids.get(target)
        if not target_ids or fragment not in target_ids:
            broken.add(f"{source} -> {target}#{fragment}")
    return sorted(broken)


def local_target(path):
    target = unquote(path).lstrip("/")
    if target == "home":
        return "index.html"
    if target in {"about", "contact", "enquiry", "machine", "products"}:
        return target + ".html"
    return target + "index.html" if not target or target.endswith("/") else target


def breadcrumb_paths(schema):
    elements = schema["itemListElement"]
    if len(elements) < 2 or [entry.get("position") for entry in elements] != list(range(1, len(elements) + 1)):
        raise ValueError("invalid breadcrumb order")
    if any(entry.get("@type") != "ListItem" or not entry.get("name") for entry in elements):
        raise ValueError("invalid breadcrumb item")
    return [entry["item"] for entry in elements[:-1]]


def audit(paths):
    issues, targets, titles, descriptions = [], set(), [], []
    product_count, breadcrumb_count = 0, 0
    ids, fragments, entity_ids = {}, [], set()
    approved = json.loads((ROOT / "content/veekay-media-review.json").read_text(encoding="utf-8"))["approved_product_images"]
    for path in paths:
        page = Page()
        try:
            page.feed((ROOT / path).read_text(encoding="utf-8"))
        except (OSError, ValueError) as error:
            issues.append(f"{path}: {error}")
            continue
        if len(page.titles) != 1 or not page.titles[0]:
            issues.append(f"{path}: expected exactly one nonempty title")
        if sum(level == 1 and bool(value) for level, value in page.headings) != 1:
            issues.append(f"{path}: expected exactly one nonempty H1")
        previous = 0
        for level, value in page.headings:
            if level > previous + 1 or not value:
                issues.append(f"{path}: unexpected H{level} after H{previous} ({value})")
            previous = level
        if "noindex" not in {item.strip() for item in page.meta.get("robots", "").lower().split(",")}:
            issues.append(f"{path}: missing staging noindex")
        title = page.titles[0] if page.titles else ""
        description = page.meta.get("description", "").strip()
        if not description:
            issues.append(f"{path}: missing meta description")
        titles.append(title)
        descriptions.append(description)
        base_url = f"{STAGING}/{path}"
        ids[path] = page.ids
        for link in page.links:
            resolved = urlsplit(urljoin(base_url, link))
            if resolved.netloc != "127.0.0.1":
                continue
            target = local_target(resolved.path)
            targets.add(target)
            if resolved.fragment:
                fragments.append((path, target, unquote(resolved.fragment)))
        for src, alt in page.images:
            if alt is None:
                issues.append(f"{path}: image without an alt attribute")
            if not src:
                continue
            image = urlsplit(urljoin(base_url, src)).path.lstrip("/")
            if not image.startswith(ALLOWED_ILLUSTRATIONS) and image not in approved:
                issues.append(f"{path}: image outside the approved illustration/product scope: {image}")
        joined_text = " ".join(" ".join(page.visible_text).split())
        page_breadcrumbs = 0
        for schema in page.schemas:
            if schema.get("@type") == "Product":
                product_count += 1
                if not schema.get("model") or not schema.get("isBasedOn") or "offers" in schema or "aggregateRating" in schema:
                    issues.append(f"{path}: incomplete or unsupported Product data")
                else:
                    if schema["name"] not in joined_text or schema["isBasedOn"].get("url") not in page.links:
                        issues.append(f"{path}: product identity or source is missing from the page")
                    for claim in schema.get("additionalProperty", []):
                        if claim.get("name") not in joined_text or str(claim.get("value")) not in joined_text:
                            issues.append(f"{path}: structured product attribute is missing from the page")
            elif schema.get("@type") == "BreadcrumbList":
                page_breadcrumbs += 1
                breadcrumb_count += 1
                try:
                    for item in breadcrumb_paths(schema):
                        parsed = urlsplit(item)
                        if not item.startswith("/") or parsed.netloc or parsed.query or parsed.fragment:
                            raise ValueError("invalid local breadcrumb URL")
                        if local_target(parsed.path) not in paths:
                            raise ValueError(f"unknown breadcrumb destination {item}")
                except (KeyError, ValueError) as error:
                    issues.append(f"{path}: {error}")
                if not page.has_breadcrumb_nav:
                    issues.append(f"{path}: breadcrumb data needs visible navigation")
            elif schema.get("@type") == "Organization":
                entity_ids.add(schema.get("@id"))
                if schema.get("name") != "Vee Kay Enterprises" or "Kirti Nagar Industrial Area" not in joined_text:
                    issues.append(f"{path}: organization data does not match the displayed identity and address")
            elif schema.get("@type") in {"AboutPage", "ContactPage"}:
                if schema.get("mainEntity", {}).get("@id") != "/#veekay":
                    issues.append(f"{path}: inconsistent organization link")
        if path.startswith(("printers/", "applications/", "resources/", "support/", "consumables/")) and page_breadcrumbs != 1:
            issues.append(f"{path}: expected one structured breadcrumb")
    for target in sorted(targets):
        destination = (ROOT / target).resolve()
        if not destination.is_relative_to(ROOT) or not destination.is_file():
            issues.append(f"Broken local target: {target}")
    for label, values in (("title", titles), ("description", descriptions)):
        issues.extend(f"Duplicate {label}: {value!r}" for value, count in Counter(values).items() if value and count > 1)
    if entity_ids != {"/#veekay"}:
        issues.append("Organization identity changed or is missing")
    issues.extend("Broken local fragment: " + broken for broken in find_broken_local_fragments(set(paths), fragments, ids))
    return issues, len(targets), len(set(fragments)), product_count, breadcrumb_count


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--origin", default="https://veekay.example", help="Canonical host for this dry run")
    parser.add_argument("--sitemap", action="store_true", help="Print the dry-run XML after the audit instead of writing a public file")
    args = parser.parse_args()
    paths = public_paths()
    try:
        index, xml = build_release_index(args.origin, paths)
        doc = ET.fromstring(xml)
        urls = [element.text for element in doc.iter("{http://www.sitemaps.org/schemas/sitemap/0.9}loc")]
    except (ValueError, ET.ParseError) as error:
        parser.error(str(error))
    issues, links, fragments, products, breadcrumbs = audit(paths)
    if len(urls) != len(set(urls)) or set(urls) != set(index.values()):
        issues.append("Dry-run sitemap and canonical map disagree")
    if set(index) & {"machine.html", "enquiry.html", "quote/index.html", "compare/index.html"}:
        issues.append("Search utility appeared in the canonical plan")
    aliases = json.loads((ROOT / "content/veekay-legacy-paths.json").read_text(encoding="utf-8"))
    destination_paths = {urlsplit(url).path for url in index.values()}
    for source, target in aliases.items():
        if not LEGACY_PATH.fullmatch(source) or source + "/" in destination_paths or target not in destination_paths:
            issues.append(f"Invalid legacy mapping: {source} → {target}")
    if issues:
        for issue in issues:
            print(issue)
        return 1
    print(f"{len(paths)} pages, {links} local targets, {fragments} fragment link references, {products} Product records, "
          f"{breadcrumbs} breadcrumbs, {len(index)} canonical candidates, {len(aliases)} legacy routes.")
    if args.sitemap:
        print(xml)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
