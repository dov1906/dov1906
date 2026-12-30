#!/usr/bin/env python3
"""Filtre les flux selon les règles du Radar (version du 21 déc. 2026) et suit la date de première vue.

Usage : candidates.py <dossier des flux> <dossier de sortie>
Le dossier des flux contient feeds_ats.json, goozali_jobs.json et jobradar.json (ce dernier peut manquer).
Écrit dans le dossier de sortie :
  seen.json        clé d'annonce -> [première vue, dernière vue]
  candidates.json  toutes les annonces ouvertes conformes aux règles, avec leur date de première vue,
                   les compteurs par source et par raison de rejet, et les rejets limites.
Le scan du soir ne lit que les annonces dont la première vue est postérieure à son dernier passage.
"""
import json
import re
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

SRC, OUT = Path(sys.argv[1]), Path(sys.argv[2])
TODAY = datetime.now(timezone.utc).date()
MAX_AGE = 30          # jours : au-delà, l'annonce n'est pas proposée
FORGET = 60           # jours sans revoir une clé avant de l'oublier

# ---------------------------------------------------------------- boîtes
TIER1 = {"meta", "microsoft", "nvidia", "apple", "millennium", "worldquant", "bloomberg",
         "goldmansachs", "jpmorgan", "jpmorganchase", "openai", "anthropic"}
TIER2 = {"amazon", "aws", "amazonwebservices", "annapurnalabs", "monday", "mondaycom", "wix", "checkpoint",
         "cyberark", "mobileye", "paloaltonetworks", "wiz", "elbitsystems", "elbit", "iai", "rafael",
         "intel", "qualcomm", "salesforce", "cisco", "dell", "delltechnologies", "broadcom", "paypal", "snyk",
         "fireblocks", "jfrog", "appsflyer", "sentinelone", "catonetworks", "gong", "datadog", "mongodb",
         "elastic", "gitlab", "okta", "zscaler", "navan", "lemonade", "moonactive", "elevenlabs",
         "lightricks", "ai21", "ai21labs", "vastdata", "cyera", "armis", "rapyd", "fiverr", "etoro",
         "papayaglobal", "melio", "tipalti", "solaredge", "orcasecurity", "axonius", "island", "via",
         "taboola", "similarweb", "riskified", "forter", "payoneer", "walkme", "samsung", "ibm", "oracle",
         "sap", "vmware", "redhat", "snowflake", "databricks", "stripe", "uber", "booking", "ebay",
         "playtika", "nice", "varonis", "sapiens", "amdocs", "applied materials", "marvell", "arm",
         "motorolasolutions", "snap", "snapinc", "ceva", "hillcrestlabs", "figma", "rubrik", "samsara", "redis", "kaltura", "tipalti", "torq", "transmitsecurity", "bigid", "irregular", "upwind", "torq", "drivenets", "aikido", "aikidosecurity"}
# ESN, sociétés de placement, cabinets : jamais ajoutés
BODYSHOP = re.compile(r"gotfriends|infinity labs|matrix|malam|\bness\b|\bsela\b|john bryce|experis|manpower|"
                      r"qualitest|taldor|bynet|ethosia|sqlink|\bepam\b|jobgether|deloitte|\bpwc\b|kpmg|accenture|"
                      r"\bey\b|ernst|tata|infosys|wipro|capgemini|cognizant|aman group|one1|hi-?tech jobs|"
                      r"nisha|dialog|logika|elad|emet|abra|comm-?it|yael group|adecco|randstad|recruit|staffing|"
                      r"placement|headhunt|talent|stealth|confiden|sme careers", re.I)
# Boîtes que Dov a déjà écartées en bloc le 7 déc. (trop petites ou hors cible pour lui) : on ne les repropose pas
SKIP = {re.sub(r"[^a-z0-9]+", "", x.lower()) for x in """AllCloud|Commit|Compie Pro|Compie Technologies|Gini Apps|Gini-Apps|
Moveo Group|MoovingON|Profisea Labs|TLVTech|QualityAI|TSG|Integress, Inc.|Unilink Ltd.|iGATES|Mobile Group|
Novilis Software Systems|OpenLM|Brainstorm All Ltd.|Enercon|Sequence Technologies|Peak Innovation|Friendly Technologies|
Energy Team|Gesher Systems|EraBorn|FinMe|finitiOne|Kibeeri|Jetweb|Signalz|TreeX|TRIMPACT|Ubiqam|Varolio|plnty.app|
Wind Turbine Corp|Digital Combat Academy (DCA)|Kamario Games Studio|Nitro Studios|Eclipse Clinic|Kobre & Kim|Allpha|Adte|
AiGENT-TECH|AI Light|Aqurate Data|Automatiq.ai|Avon AI|AxonPulse|Blaise|Bulwarx|Cymphony Security|
DCX - Mission Critical Engineering - Israel|Just Procure|JustBacked|Edventure|GO-OUT|HighLander|iCloudius|Materialspace|
Monticello|Octopus Systems|Omnisys|Oversee Travel|OP Innovate|Roojoom|Securepush|Senseer|SkyGini|SoluGen AI|TravelBooster|
Webiks|Yael Korentec Technologies|YL Ventures|Bay|Arazim|ARAN Software|Alcon Systems Ltd.|Gita Technologies|ESP710|
Nubo Software|PIXEL SIGHT|QSphera|Scala Biodesign|Biolojic Design, Ltd.|Casa Labs|TAIRC|BYC|GroWings Robotx|G STAT|
Innodata Inc.|Ongage|Apptor|NLP IL - Natural Language Processing Israel|Robotic Imaging, Inc.|KayHut|BugSec|
InfinityLabs R&D|Log-On Software|comblack|Alignerr|Ready Group""".replace("\n", "").split("|")}
GOOGLE = re.compile(r"\bgoogle\b|\bwaze\b|deepmind", re.I)   # Dov suit Google lui-même
NAMES = {"gongio": "Gong", "sentinellabs": "SentinelOne", "tripactions": "Navan", "eonio": "Eon",
         "monticelloam": "Monticello", "wix2": "Wix", "checkpointsoftwaretechnologies2": "Check Point",
         "kalturainc": "Kaltura", "nexarinc": "Nexar", "monday.com": "monday.com", "catonetworks": "Cato Networks",
         "orcasecurity": "Orca Security", "transmitsecurity": "Transmit Security", "saltsecurity": "Salt Security",
         "jfrog": "JFrog", "bigid": "BigID", "appsflyer": "AppsFlyer", "gitlab": "GitLab", "mongodb": "MongoDB",
         "scaleops": "ScaleOps", "wizinc": "Wiz", "tipaltisolutions": "Tipalti", "nice": "NICE", "snyk": "Snyk",
         "sisense": "Sisense", "redis": "Redis", "snowflake": "Snowflake", "armis": "Armis", "beyondtrust": "BeyondTrust", "walkme": "WalkMe", "honeybook": "HoneyBook",
         "similarweb": "Similarweb", "moonactive": "Moon Active", "elevenlabs": "ElevenLabs", "phasev": "PhaseV"}
SUFFIX = {"inc", "ltd", "llc", "corp", "co", "software", "technologies", "technology", "group", "israel",
          "com", "io", "labs", "limited"}


def ckey(s):
    w = [x for x in re.split(r"[^a-z0-9]+", re.sub(r"\([^)]*\)", " ", str(s or "").lower())) if x]
    while len(w) > 1 and w[-1] in SUFFIX:
        w.pop()
    return "".join(w)


def tkey(s):
    return re.sub(r"[^a-z0-9֐-׿]+", "", str(s or "").lower())


def tier_of(company, known=False):
    k = ckey(company)
    if k in TIER1:
        return "1"
    if k in TIER2 or any(k.startswith(x) for x in ("amazon", "elbit", "nvidia", "microsoft")):
        return "1" if k.startswith(("nvidia", "microsoft")) else "2"
    return "3" if known else "?"       # « ? » : boîte hors de nos listes, à juger par le scan (doute = on n'ajoute pas)


# ---------------------------------------------------------------- zones
NORTH = re.compile(r"haifa|yokne|yoqne|caesarea|tefen|karmiel|migdal|tirat|nesher|\bakko\b|acre|kiryat (bialik|motzkin|"
                   r"ata|yam|shmona)|nahariya|afula|nazareth|misgav|north", re.I)
OUTZONE = re.compile(r"jerusalem|beer[ '-]?sheva|be'?er[ -]?sheva|ashdod|ashkelon|eilat|dimona|kiryat gat|sderot|"
                     r"\barad\b|yeruham|ofakim|netivot|\bomer\b|south|negev|modi'?in illit", re.I)
CENTER = re.compile(r"tel[ -]?aviv|\btlv\b|herzliya|ramat[ -]?(gan|hasharon|ha-sharon)|petah|petach|ra'?anana|"
                    r"netanya|rehovot|hod hasharon|kfar saba|bnei brak|givatayim|holon|rishon|airport city|"
                    r"or yehuda|rosh ha'?ayin|lod\b|ness ziona|yavne|yehud|kiryat ono|shoham|center|central|"
                    r"gush dan|sharon|modi'?in|bat yam|even yehuda|kadima|azor", re.I)


def region_of(loc):
    s = str(loc or "")
    if re.search(r"\bremote\b|work from home|anywhere", s, re.I):
        return "Remote"
    if CENTER.search(s):
        return "TLV/Centre"       # une annonce ouverte aussi au centre reste au centre
    if NORTH.search(s):
        return "Haïfa/Nord"
    if OUTZONE.search(s):
        return "Autre"
    return "TLV/Centre?"          # ville non lue : à confirmer sur la fiche


# ---------------------------------------------------------------- intitulés (mêmes règles que offTarget dans la page)
KEEP = re.compile(r"front.?end|software|developer|programmer|back-?end|full.?stack|\bmobile\b|android|\bios\b|devops|devsecops|"
                  r"\bsre\b|site reliability|platform|infrastructure|\binfra\b|cloud engineer|firmware|embedded|c\+\+|"
                  r"\bpython\b|\bjava\b|golang|\brust\b|kotlin|node\.?js|machine learning|\bml\b|mlops|\bai\b|gen ?ai|"
                  r"\bllm|deep learning|computer vision|\bnlp\b|forward deployed|member of (the )?technical staff|"
                  r"real.?time|\bkernel\b|\blinux\b|compiler|low.?level|algorithm|research engineer|"
                  r"r&d engineer|systems? engineer|\bengineer(ing)? (i|ii|1|2)\b|new grad|graduate|"
                  r"מפתח|מהנדס|פיתוח|תוכנה|פולסטאק|פול סטאק|בקאנד|בק אנד|פרונטאנד|דבאופס|למידת מכונה|בינה מלאכותית", re.I)
# Un intitulé gardé doit nommer un métier de développement, et aucun métier voisin (vente, juridique, contenu…)
ROLE = re.compile(r"engineer|developer|programmer|devops|\bsre\b|\bsde\b|\bswe\b|member of (the )?technical staff|"
                  r"software|firmware|full.?stack|back-?end|מפתח|מהנדס|פיתוח|תוכנה|פולסטאק|פול סטאק|בקאנד|בק אנד|דבאופס", re.I)
NONDEV = re.compile(r"account (executive|manager)|counsel|legal|attorney|editor|creator|designer|marketing|"
                    r"business development|finance|accountant|writer|recruit|talent|partner|evangelist|advocate|"
                    r"trainer|instructor|operations manager|procurement|buyer|technician|operator|"
                    r"הדרכה|מדריך|למידה|priority|wordpress", re.I)
SOFT = {"research engineer, boîte hors liste", "algorithmes hors ML", "Haïfa ou nord hors tier 1",
        "solutions non IA"}


def off_target(title, tier, region):
    t = re.sub(r"member of (the )?technical staff", "", title, flags=re.I)
    # Dov, 30 déc. 2026 : l'hébreu n'écarte plus aucun poste (annonce en hébreu ou hébreu demandé).
    if re.search(r"electronic warfare|\bew\b", t, re.I):
        return "electronic warfare"
    if re.search(r"\bresearcher\b|\bscientist\b", t, re.I):
        return "researcher"
    if re.search(r"research engineer", t, re.I) and tier == "?":
        return "research engineer, boîte hors liste"
    if re.search(r"devsecops|secops|security (research )?engineer", t, re.I):
        return "sécurité"
    if re.search(r"\bsre\b|site reliability", t, re.I) and not re.search(r"software|platform|devops|developer", t, re.I):
        return "SRE pur"
    if re.search(r"firmware", t, re.I) and not re.search(r"software|embedded|\bsw\b|c\+\+", t, re.I):
        return "firmware pur"
    if re.search(r"\b(senior|sr|lead|leader|staff|principal|head|manager|director|vp|chief|architect|expert|"
                 r"distinguished|fellow|specialist)\b|בכיר|ראש צוות|ראש קבוצת|מנהל|ארכיטקט", t, re.I):
        return "intitulé senior, lead ou architecte"
    if re.search(r"\b(intern|internship|student|maternity|temporary|fixed.?term|contractor|freelance)\b|סטודנט|"
                 r"משרה חלקית|מחליף|מחליפה|לידה", t, re.I):
        return "stage, étudiant ou CDD"
    if re.search(r"\bproduct (owner|manager)\b|\btpm\b|\b(program|project) manager\b|\bdata (scientist|analyst|"
                 r"engineer)\b|\bbi\b|business intelligence|analytics engineer|\banalyst\b", t, re.I):
        return "PM ou data"
    if re.search(r"\b(qa|sdet|quality|tester|testing|test engineer|in test|validation|verification|automation engineer)\b|"
                 r"בודק|בדיקות|אוטומציה|ולידציה", t, re.I):
        return "QA, test ou vérification"
    if re.search(r"physical design|\bsta\b|place (and|&) route|\b(rtl|dft|asic|analog|layout|pcb)\b", t, re.I) \
            and not re.search(r"software|firmware", t, re.I):
        return "hardware, électronique ou radar"
    sw = re.search(r"software|developer|programmer|firmware|back-?end|full.?stack|devops|machine learning|\bml\b|\bai\b",
                   t, re.I)
    if not sw and re.search(r"\b(asic|soc|rtl|dft|fpga|vlsi|chip|ic design|rf|analog|board|layout|electronics?|"
                            r"electrical|mechanical|optics?|optical|hardware|physical design|circuit|silicon|pcb|"
                            r"radar|signal processing|dsp|avionics?|flight control|navigation|gnc|process|"
                            r"manufacturing|packaging|photonics|logic design)\b", t, re.I):
        return "hardware, électronique ou radar"
    if re.search(r"algorithm", t, re.I) and not re.search(r"machine learning|deep learning|\bml\b|\bai\b|nlp|llm|"
                                                          r"vision|software", t, re.I):
        return "algorithmes hors ML"
    if re.search(r"\bsolutions? (architect|consultant|engineer)\b", t, re.I) and not re.search(
            r"\bai\b|gen ?ai|llm|agent", t, re.I):
        return "solutions non IA"
    if re.search(r"\b(dba|database administrator|sysadmin|system administrator|help ?desk|support|customer success|"
                 r"pre-?sales|sales|implementation|delivery|salesforce|qlik|cobol|pl/?sql|nifi|sap|erp|crm|"
                 r"ai adoption|product specialist|technical writer|recruiter|it (manager|specialist|engineer|"
                 r"administrator)|security (researcher|analyst)|soc analyst|penetration|red team|"
                 r"application engineer|field engineer|customer engineer)\b", t, re.I):
        return "poste non-dev"
    if not KEEP.search(t) or not ROLE.search(t) or NONDEV.search(t):
        return "pas un poste de développement"
    if region == "Autre":
        return "zone hors centre"
    if region == "Haïfa/Nord" and tier != "1":
        return "Haïfa ou nord hors tier 1"
    return ""


AGG = re.compile(r"linkedin\.com|jobify360|jobless\.dev|builtin\.com|clearancejobs|remoteglide|hiretik|alljobs|drushim|"
                 r"indeed\.|glassdoor|jooble|emploive|techmap|goozali|secrettelaviv|gotfriends|jobmaster|"
                 r"ziprecruiter|wellfound|simplyhired|talent\.com|jobinfo|sqlink|nisha\.co|ethosia", re.I)
BOARDS = ("Greenhouse", "Lever", "Ashby", "SmartRecruiters")
UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")


def iso(s):
    m = re.match(r"(\d{4}-\d{2}-\d{2})", str(s or ""))
    if m:
        return m.group(1)
    for fmt in ("%B %d, %Y", "%b %d, %Y", "%d/%m/%Y", "%d.%m.%Y"):
        try:
            return datetime.strptime(str(s).strip(), fmt).date().isoformat()
        except Exception:
            pass
    return ""


def days(d):
    try:
        return (TODAY - date.fromisoformat(d)).days
    except Exception:
        return None


def load(name):
    try:
        d = json.loads((SRC / name).read_text())
        gen = iso(d.get("generated")) if isinstance(d, dict) else ""
        if name == "goozali_jobs.json" and gen and (days(gen) or 0) > 3:
            raise ValueError(f"figé depuis le {gen}")   # la source est en panne : ses annonces ne prouvent plus rien
        return d if isinstance(d, list) else d.get("jobs", [])
    except Exception as e:
        print(f"source ignorée : {name} ({e})", file=sys.stderr)
        return None


def job_id(key, url):
    """Identifiant du poste tel que le site le donne (sert à retrouver un job déjà en base)."""
    u = str(url or "")
    m = UUID.search(key) or UUID.search(u.lower())
    if m:
        return m.group(0)
    li = re.search(r"linkedin\.com/.*?(\d{8,})", u)
    if li:
        return "li" + li.group(1)
    cm = re.findall(r"/([0-9A-Z]{2}\.[0-9A-Z]{3})(?=/|$|\?)", u)          # Comeet : .../FE.573
    if cm:
        return cm[-1]
    gh = re.search(r"gh_jid=(\d+)|greenhouse\.io/[^?#]*?/jobs/(\d+)", u)
    if gh:
        return gh.group(1) or gh.group(2)
    wd = re.search(r"myworkdayjobs\.com/.*_([A-Za-z]{0,3}-?\d{4,}(?:-\d+)?)(?:[/?#]|$)", u)
    if wd:
        return wd.group(1)
    k = re.sub(r"^(jr|gz)-", "", key)
    return k.split(":")[-1] if ":" in k else (k.split("-", 1)[1] if "-" in k else k)


def items():
    """Rend (source, clé, boîte, intitulé, lieu, url, date de publication, années ou None)."""
    for i in load("feeds_ats.json") or []:
        s, c = i.get("source", ""), str(i.get("company", ""))
        name = "Amazon" if s == "Amazon" else NAMES.get(c.lower(), c.capitalize() if s in BOARDS else c)
        yield ("Flux ATS (%s)" % s, str(i.get("id")), name, i.get("title") or "", i.get("location") or "",
               i.get("url") or "", iso(i.get("posted")), None, "", c if s == "Amazon" else "")
    for i in load("goozali_jobs.json") or []:
        y = i.get("exp") if isinstance(i.get("exp"), (int, float)) else None
        yield ("Goozali", "gz-" + str(i.get("id")), str(i.get("company") or ""), i.get("title") or "",
               i.get("location") or "", i.get("url") or "", iso(i.get("posted")), y, "", "")
    for i in load("jobradar.json") or []:
        y = i.get("years") if isinstance(i.get("years"), (int, float)) else None
        yield ("Job Radar (Elichaiza)", "jr-" + str(i.get("id")), str(i.get("company") or ""), i.get("title") or "",
               i.get("location") or "", i.get("url") or "", iso(i.get("posted")) or iso(i.get("firstSeen")), y,
               iso(i.get("firstSeen")), "")


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    seen_path = OUT / "seen.json"
    try:
        seen = json.loads(seen_path.read_text())
    except Exception:
        seen = {}
    boot = not seen
    today = TODAY.isoformat()
    per_src, rejects, kept, limits = {}, {}, {}, []
    for it in items():
        src, key, co, title, loc, url, posted, years, first_hint, team = it
        if not key or not title:
            continue
        st = per_src.setdefault(src, {"vus": 0, "conformes": 0})
        st["vus"] += 1
        if key in seen:
            seen[key][1] = today
        else:
            # premier passage du script : on reprend la date de l'annonce pour ne pas tout déclarer « nouveau »
            seen[key] = [(first_hint or posted or today) if boot else today, today]
        tier, region = tier_of(co, src.startswith("Flux ATS")), region_of(loc)
        why = ""
        if GOOGLE.search(co):
            why = "Google ou Waze (suivi par Dov)"
        elif BODYSHOP.search(co) or not co.strip() or re.search(r"[\u0590-\u05ff]", co):
            why = "ESN, placement ou annonce anonyme"
        elif ckey(co) in SKIP or re.sub(r"[^a-z0-9]+", "", co.lower()) in SKIP or any(
                len(x) >= 5 and ckey(co).startswith(x) for x in SKIP):
            why = "boîte déjà écartée par Dov"
        elif years is not None and years >= 6:
            why = "6 ans et plus"
        else:
            why = off_target(title, tier, region)
        age = days(posted)
        if not why and age is not None and age > MAX_AGE and not src.startswith("Flux ATS (Greenhouse"):
            why = "annonce de plus de 30 jours"   # Greenhouse ne donne qu'une date de mise à jour
        if why:
            rejects[why] = rejects.get(why, 0) + 1
            if why in SOFT and tier in ("1", "2"):
                limits.append({"co": co, "t": title, "loc": loc, "url": url, "why": why, "tier": tier,
                               "seen": seen[key][0]})
            continue
        st["conformes"] += 1
        agg = bool(AGG.search(url)) or not url
        jid = job_id(key, url)
        c = {"k": key, "src": src, "co": co, "ck": ckey(co), "t": title.strip(), "tk": ckey(co) + "|" + tkey(title),
             "loc": loc, "region": region, "tier": tier, "url": url, "agg": agg, "posted": posted,
             "seen": seen[key][0], "jobId": jid, "years": years, "team": team,
             "id": (ckey(co) + "-" + (jid[:8] if UUID.fullmatch(jid) else jid)).lower(),
             "junior": bool(re.search(r"junior|graduate|new grad|entry|\bjr\b|university|early career|associate", title, re.I))}
        old = kept.get(c["tk"])
        if old:                                  # même boîte, même intitulé : on garde le lien direct
            if old["agg"] and not agg:
                c["alt"] = [old["url"]] + old.get("alt", [])
                c["seen"] = min(c["seen"], old["seen"])
                kept[c["tk"]] = c
            else:
                old.setdefault("alt", []).append(url)
                old["seen"] = min(old["seen"], c["seen"])
                if old["years"] is None:
                    old["years"] = years
        else:
            kept[c["tk"]] = c
    # oubli des clés disparues depuis longtemps
    limit = (TODAY - timedelta(days=FORGET)).isoformat()
    seen = {k: v for k, v in seen.items() if v[1] >= limit}
    seen_path.write_text(json.dumps(seen, ensure_ascii=False, separators=(",", ":"), sort_keys=True))
    out = sorted(kept.values(), key=lambda c: (c["tier"].replace("?", "9"), not c["junior"], c["agg"], c["co"].lower(), c["t"]))
    limits.sort(key=lambda x: (x["tier"], x["co"], x["t"]))
    res = {"generated": datetime.now(timezone.utc).isoformat(), "regles": "21 déc. 2026", "sources": per_src,
           "rejets": dict(sorted(rejects.items(), key=lambda x: -x[1])), "limites": limits, "jobs": out}
    (OUT / "candidates.json").write_text(json.dumps(res, ensure_ascii=False, separators=(",", ":")))
    print(json.dumps({"conformes": len(out), "sources": per_src, "rejets": res["rejets"], "limites": len(limits),
                      "cles": len(seen), "premier passage": boot}, ensure_ascii=False))


if __name__ == "__main__":
    main()
