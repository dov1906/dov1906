#!/usr/bin/env python3
"""Construit open.json (annonces ouvertes aujourd'hui) à partir des flux. Usage : build_open.py <dossier des flux> <sortie>

Le dossier contient feeds_ats.json, feeds_status.json, goozali_jobs.json et jobradar.json.
Le fichier produit est lu par la page du Radar (fichier open.json de l'artefact).
"""
import json, re, sys
from datetime import date, timedelta
from urllib.parse import urlparse, parse_qs
src, out = sys.argv[1], sys.argv[2]
TOK = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d{5,}")
def toks(u): return TOK.findall((u or "").lower())
def title_key(s): return re.sub(r"[^a-z0-9֐-׿]+", "", (s or "").lower())
def board_key(u):
    try: x = urlparse(u or "")
    except Exception: return ""
    if not x.hostname: return ""
    h = re.sub(r"^www\.", "", x.hostname.lower()); p = [s.lower() for s in x.path.split("/") if s]
    p0 = p[0] if p else ""
    if re.search(r"(^|\.)greenhouse\.io$", h):
        return "gh:" + ((parse_qs(x.query).get("for", [""])[0]).lower() if p0 == "embed" else p0)
    if re.search(r"(^|\.)lever\.co$", h): return "lever:" + p0
    if h == "jobs.ashbyhq.com": return "ashby:" + p0
    if re.search(r"(^|\.)smartrecruiters\.com$", h): return "sr:" + p0
    return "host:" + h
def pos_key(u):
    u = re.sub(r"#.*$", "", (u or "").strip().lower())
    m = re.search(r"linkedin\.com/.*?(\d{8,})", u)
    return "li:" + m.group(1) if m else re.sub(r"/+$", "", u)
ATS = {"Greenhouse": "gh", "Lever": "lever", "Ashby": "ashby", "SmartRecruiters": "sr", "Comeet": "comeet", "Workday": "wd",
       "Recruitee": "recruitee", "Page": "page"}
STAT = {"greenhouse": "gh", "lever": "lever", "ashby": "ashby", "smartrecruiters": "sr"}
CO_ALIAS = {"tripactions": ["navan"], "sentinellabs": ["sentinelone"], "gongio": ["gong"], "eonio": ["eon"], "monticelloam": ["monticello"],
            "wix2": ["wix"], "checkpointsoftwaretechnologies2": ["checkpoint"], "kalturainc": ["kaltura"], "nexarinc": ["nexar"], "monday.com": ["monday"],
            "amazon": ["aws", "amazonwebservices"], "elbit": ["elbitsystems"], "wizinc": ["wiz"], "tipaltisolutions": ["tipalti"],
            "palo alto networks": ["paloalto"], "dell technologies": ["dell"]}
# Sites lus en entier par le flux : une annonce absente y est fermée
FULL = ("elbit", "amazon", "nvidia")
ats = json.load(open(src + "/feeds_ats.json")); status = json.load(open(src + "/feeds_status.json"))
alias, clash, items, co, count = {}, set(), [], {}, {}
def add_alias(k, c):
    if not k or k.endswith(":"): return
    if k in alias and alias[k] != c: clash.add(k)
    alias.setdefault(k, c)
for k in status.get("sources", {}):
    if ":" in k:
        a, b = k.split(":", 1)
        if a in STAT: add_alias(STAT[a] + ":" + b.lower(), STAT[a] + ":" + b.lower())
for i in ats["jobs"]:
    s, comp = i.get("source", ""), str(i.get("company", ""))
    canon = (ATS[s] + ":" + comp.lower()) if s in ATS else s.lower()
    add_alias(board_key(i.get("url")), canon)
    t = set(toks(i.get("url"))) | set(toks(str(i.get("id", ""))))
    items.append([canon, " ".join(sorted(t)), title_key(i.get("title")), i.get("url", "")])
    count[canon] = count.get(canon, 0) + 1
    raw = comp.lower() if s in ATS else s.lower()
    for key in [re.sub(r"[^a-z0-9]+", "", raw)] + CO_ALIAS.get(raw, []):
        if key: co.setdefault(key, canon)
for k in clash: alias.pop(k, None)
neg = sorted(c for c, n in count.items() if n > 0 and (c.split(":")[0] in ("gh", "lever", "ashby", "sr") or c in FULL))
pos = set()
for name in ("goozali_jobs.json", "jobradar.json"):
    try:
        d = json.load(open(src + "/" + name)); l = d if isinstance(d, list) else d.get("jobs", [])
        if name == "goozali_jobs.json" and str(d.get("generated", ""))[:10] < (date.today() - timedelta(days=3)).isoformat():
            raise ValueError("fichier figé, source en panne")
        for i in l:
            if i.get("url"): pos.add(pos_key(i["url"]))
    except Exception as e: print("source positive ignorée :", name, e, file=sys.stderr)
res = {"generated": ats.get("generated") or status.get("generated"), "alias": alias, "neg": neg, "co": co, "items": items, "pos": sorted(pos)}
json.dump(res, open(out, "w"), ensure_ascii=False, separators=(",", ":"))
print(json.dumps({"generated": res["generated"], "items": len(items), "boards": len(count), "neg": len(neg), "alias": len(alias), "clash": sorted(clash), "pos": len(pos)}))
