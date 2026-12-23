"""Validate ordered SQLite migrations and prevent rewriting an established baseline."""
import json
import os
from pathlib import Path
import sqlite3
import subprocess

root = Path("drizzle")
journal = root / "meta" / "_journal.json"
entries = json.loads(journal.read_text())["entries"]
assert [e["idx"] for e in entries] == list(range(len(entries))), "Non-contiguous migration indexes"
assert len({e["tag"] for e in entries}) == len(entries), "Duplicate migration names"
assert all(e["tag"].startswith(f'{e["idx"]:04d}_') for e in entries), "Migration filename/index mismatch"
assert {p.stem for p in root.glob("*.sql")} == {e["tag"] for e in entries}, "SQL files and journal differ"
base = os.environ.get("BASE_SHA", "")
if base and set(base) != {"0"}:
    tracked = subprocess.run(["git", "cat-file", "-e", f"{base}:scripts/validate-migrations.py"], capture_output=True)
    if tracked.returncode == 0:
        previous = json.loads(subprocess.check_output(["git", "show", f"{base}:{journal}"]))["entries"]
        assert entries[:len(previous)] == previous, "Existing migration journal entries changed"
        for old in previous:
            for path in (root / (old["tag"] + ".sql"), root / "meta" / f'{old["idx"]:04d}_snapshot.json'):
                expected = subprocess.check_output(["git", "show", f"{base}:{path}"])
                assert path.read_bytes() == expected, f"Published migration modified: {path}"
db = sqlite3.connect(":memory:")
for entry in entries:
    db.executescript((root / (entry["tag"] + ".sql")).read_text())
    print("Applied", entry["tag"])
assert db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
print("Migration checks passed.")
