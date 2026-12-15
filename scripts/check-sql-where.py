#!/usr/bin/env python3
"""Prüft Migrationen auf UPDATE/DELETE ohne WHERE (Supabase blockiert das über die API)."""
import glob, re, sys

IGNORE = {"20261214000008_ki_ak_info.sql"}  # durch 20261215000010_ki_where.sql ersetzt
problems = []
for f in sorted(glob.glob("supabase/migrations/*.sql")):
    if f.split("/")[-1] in IGNORE:
        continue
    s = open(f, encoding="utf-8").read()
    for m in re.finditer(r"\b(update|delete from)\s+public\.\w+[^;]*;", s, re.I | re.S):
        if not re.search(r"\bwhere\b", m.group(0), re.I):
            problems.append(f"{f}:{s[:m.start()].count(chr(10)) + 1}: {' '.join(m.group(0).split())[:90]}")
print("\n".join(problems) or "OK: alle UPDATE/DELETE haben ein WHERE")
sys.exit(1 if problems else 0)
