"""Prepare an offline canonical and sitemap plan for reviewed routes."""

import re

_NONINDEXABLE = {'/machine', '/enquiry', '/compare/', '/quote/', '/404.html', '/404/'}
_SEG_RE = re.compile(r'^[a-z0-9][a-z0-9-]*$')
_DOMAIN_RE = re.compile(r"https://((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63})/?", re.ASCII | re.IGNORECASE)

def _validate_origin(origin: str) -> str:
    match = _DOMAIN_RE.fullmatch(origin) if isinstance(origin, str) else None
    if not match or len(match[1]) > 253:
        raise ValueError('Expected a bare HTTPS origin using a domain name')
    return f"https://{match[1].lower()}"


def _validate_and_canonicalize(path: str) -> str:
    if not isinstance(path, str) or not path.endswith('.html') or '\\' in path:
        raise ValueError(f'Invalid path: {path}')
    if any(c in path for c in '%?#') or path.startswith('/'):
        raise ValueError(f'Invalid path: {path}')
    segments = path.split('/')
    if any(s in ('', '.', '..') for s in segments):
        raise ValueError(f'Invalid traversal or empty segment: {path}')
    for i, seg in enumerate(segments):
        base = seg[:-5] if i == len(segments) - 1 else seg
        if not _SEG_RE.fullmatch(base):
            raise ValueError(f'Invalid segment: {seg}')
    if path == 'index.html':
        return '/'
    if path == 'products.html':
        return '/products'
    if segments[-1] == 'index.html':
        return '/' + '/'.join(segments[:-1]) + '/'
    return '/' + path.removesuffix('.html')

def build_release_index(origin: str, paths: list[str]) -> tuple[dict[str, str], str]:
    clean_origin = _validate_origin(origin)
    canon_map = {}
    for p in paths:
        canon_path = _validate_and_canonicalize(p)
        if canon_path not in _NONINDEXABLE:
            canon_map[p] = f"{clean_origin}{canon_path}"
    sorted_urls = sorted(canon_map.values())
    xml_lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ]
    for url in sorted_urls:
        xml_lines.append(f"  <url><loc>{url}</loc></url>")
    xml_lines.append('</urlset>')
    return canon_map, '\n'.join(xml_lines)
