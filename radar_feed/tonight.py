#!/usr/bin/env python3
"""Lecture courte de candidates.json pour le scan du soir du Radar.

  tonight.py new <candidates.json> [scan.json]   nouveautés depuis le dernier passage (40 au plus)
  tonight.py coverage <candidates.json>          tous les postes conformes des boîtes tier 1 et 2 (test hebdomadaire)

scan.json est la copie du document config/scan de la base du radar :
  {"lastGen": "AAAA-MM-JJ", "rejets": {"<clé>": "AAAA-MM-JJ", ...}}
"""
import json
import sys
from datetime import date, timedelta

mode, path = sys.argv[1], sys.argv[2]
d = json.load(open(path))
jobs = d["jobs"]
FIELDS = ("k", "id", "jobId", "tk", "tier", "co", "t", "team", "loc", "region", "url", "agg", "years", "posted",
          "seen", "junior", "alt")


def line(j, fields=FIELDS):
    return json.dumps({f: j[f] for f in fields if j.get(f) not in (None, "", [], False)}, ensure_ascii=False)


if mode == "new":
    try:
        scan = json.load(open(sys.argv[3]))
    except Exception:
        scan = {}
    last = scan.get("lastGen") or (date.today() - timedelta(days=2)).isoformat()
    skip = scan.get("rejets") or {}
    new = [j for j in jobs if j["seen"] > last and j["k"] not in skip]
    print("FLUX généré le", d["generated"][:16], "| dernier passage", last, "| conformes ouverts", len(jobs),
          "| nouveaux", len(new), "| affichés", min(len(new), 40))
    print("VUS PAR SOURCE", json.dumps(d["sources"], ensure_ascii=False))
    print("REJETS PAR RAISON", json.dumps(d["rejets"], ensure_ascii=False))
    print("NOUVEAUX (ordre de priorité)")
    for j in new[:40]:
        print(line(j))
    lim = [x for x in d["limites"] if x["seen"] > last][:5]
    print("REJETS LIMITES RÉCENTS")
    for x in lim:
        print(json.dumps(x, ensure_ascii=False))
    print("LASTGEN À ÉCRIRE", d["generated"][:10] if len(new) <= 40 else last)
elif mode == "coverage":
    top = [j for j in jobs if j["tier"] in ("1", "2")]
    print("POSTES CONFORMES TIER 1-2 :", len(top))
    for j in top:
        print(line(j, ("k", "id", "jobId", "tk", "co", "t", "region", "url", "seen")))
else:
    sys.exit("mode inconnu : new | coverage")
