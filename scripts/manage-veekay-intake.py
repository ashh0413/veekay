"""Review the synthetic intake queue with your local operating-system account."""

import argparse
import json
from pathlib import Path
import sqlite3
from subprocess import TimeoutExpired

from veekay_demo_store import DEFAULT_DEMO_DB, DESKS, TRANSITIONS, OperatorQueue, copy_database

ROOT = Path(__file__).resolve().parent.parent


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", type=Path, default=DEFAULT_DEMO_DB,
                        help="Synthetic intake database in a private directory")
    actions = parser.add_subparsers(dest="action", required=True)
    queue = actions.add_parser("list", help="List synthetic receipts and fictional desk state")
    queue.add_argument("--status", choices=TRANSITIONS)
    queue.add_argument("--desk", choices=DESKS.values())
    queue.add_argument("--limit", type=int, default=25)
    health = actions.add_parser("health", help="Report aggregate synthetic backlog and failures")
    health.add_argument("--stale-minutes", type=int, default=60, help="Flag open synthetic requests at this age")
    transition = actions.add_parser("transition", help="Move a receipt through a valid local state")
    transition.add_argument("receipt")
    transition.add_argument("status", choices=TRANSITIONS)
    retention = actions.add_parser("retention", help="Review old resolved synthetic records before pruning")
    retention.add_argument("--days", type=int, required=True)
    retention.add_argument("--prune-synthetic", action="store_true", help="Delete only eligible resolved test records")
    backup = actions.add_parser("backup", help="Write a verified online snapshot to a new private file")
    backup.add_argument("destination", type=Path)
    restore = actions.add_parser("restore", help="Validate and restore a snapshot into a different new private file")
    restore.add_argument("snapshot", type=Path)
    restore.add_argument("destination", type=Path)
    options = parser.parse_args()
    if options.action == "list" and not 1 <= options.limit <= 100:
        parser.error("--limit must be between 1 and 100")
    if options.action == "health" and not 1 <= options.stale_minutes <= 10080:
        parser.error("--stale-minutes must be between 1 and 10080")
    if options.action == "retention" and not 1 <= options.days <= 3650:
        parser.error("--days must be between 1 and 3650")

    try:
        if options.action in ("backup", "restore"):
            source = options.db if options.action == "backup" else options.snapshot
            target = copy_database(source, options.destination, ROOT)
            result = {"synthetic_only": True, "action": options.action, "file": str(target)}
        else:
            queue = OperatorQueue(options.db, ROOT)
            if options.action == "list":
                result = {"synthetic_only": True, "receipts": queue.entries(options.status, options.desk, options.limit)}
            elif options.action == "health":
                result = queue.health(options.stale_minutes)
            elif options.action == "transition":
                result = queue.transition(options.receipt, options.status)
            else:
                result = queue.retention(options.days, options.prune_synthetic)
    except (OSError, ValueError, sqlite3.Error, TimeoutExpired) as error:
        parser.error(str(error))
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
