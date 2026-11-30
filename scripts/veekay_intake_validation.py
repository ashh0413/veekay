"""Isolated business validation layer for quote demo intake."""
from __future__ import annotations
import re
from typing import Any, Collection

_SCENARIOS = frozenset({"sheet-signage", "roll-graphics", "textile", "equipment"})
_ROLES = frozenset({"alternative", "required"})
_UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\Z")
_ITEM_ID_RE = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*\Z")
_MAX_ID_LEN = 96

def validate_demo_payload(data: Any, allowed_ids: Collection[str]) -> dict[str, Any]:
    """Validate intake payload strictly and return normalized copy."""
    if type(data) is not dict or data.keys() != {"mode", "key", "scenario", "lines"}:
        raise ValueError("Invalid payload structure")
    if data["mode"] != "demo":
        raise ValueError("Invalid demo mode")
    key = data["key"]
    if type(key) is not str or len(key) != 36 or not _UUID_RE.match(key):
        raise ValueError("Invalid session key")
    scenario = data["scenario"]
    if type(scenario) is not str or scenario not in _SCENARIOS:
        raise ValueError("Invalid scenario selection")
    raw_lines = data["lines"]
    if type(raw_lines) is not list or not (1 <= len(raw_lines) <= 8):
        raise ValueError("Invalid lines count")

    seen_ids: set[str] = set()
    norm_lines: list[dict[str, Any]] = []
    for line in raw_lines:
        if type(line) is not dict or line.keys() != {"id", "qty", "role"}:
            raise ValueError("Invalid line structure")
        item_id = line["id"]
        if (
            type(item_id) is not str
            or not (1 <= len(item_id) <= _MAX_ID_LEN)
            or not _ITEM_ID_RE.fullmatch(item_id)
        ):
            raise ValueError("Invalid item identifier format")
        if item_id in seen_ids:
            raise ValueError("Duplicate item identifier")
        if item_id not in allowed_ids:
            raise ValueError("Unknown item identifier")
        seen_ids.add(item_id)
        qty = line["qty"]
        if type(qty) is not int or not (1 <= qty <= 99):
            raise ValueError("Invalid quantity")
        role = line["role"]
        if type(role) is not str or role not in _ROLES:
            raise ValueError("Invalid line role")
        norm_lines.append({"id": item_id, "qty": qty, "role": role})

    return {
        "mode": "demo",
        "key": key,
        "scenario": scenario,
        "lines": norm_lines,
    }
