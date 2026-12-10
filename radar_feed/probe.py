"""Sonde temporaire : quel ATS répond pour chaque boîte à ajouter au flux."""
import json, re, sys
import requests
sys.path.insert(0, "radar_feed")
from fetch import S, ISRAEL
out = []
def rec(kind, slug, **kw):
    out.append(json.dumps({"kind": kind, "slug": slug, **kw}, ensure_ascii=False)); print(out[-1], flush=True)
def get(url, **kw):
    return S.get(url, timeout=40, **kw)
NAMES = ["wiz", "wizinc", "snyk", "lightricks", "ai21", "ai21labs", "etoro", "papayaglobal", "papaya", "melio", "meliopayments",
         "tipalti", "tipaltisolutions", "vastdata", "cyera", "cyberark", "armis", "armissecurity", "rapyd", "fiverr", "lemonade",
         "moonactive", "elevenlabs", "phasev", "torq", "upwind", "pagaya", "coralogix", "hibob", "lusha", "pentera", "aquasecurity",
         "sisense", "port", "zafran", "noma", "decart", "tabnine", "redis", "nice", "varonis", "playtika", "outbrain", "ironsource",
         "unity", "tenable", "rubrik", "snowflake", "databricks", "stripe", "samsara", "figma", "anthropic", "openai", "doubleverify",
         "wizcareers", "vast", "sentra", "cycode", "legit", "legitsecurity", "appcharge", "candid", "grip", "astrix", "silverfort",
         "claroty", "armosec", "run-ai", "runai", "deci", "aidoc", "tailor", "tailorbrands", "papaya-global", "earnix", "bluevine",
         "nextinsurance", "next-insurance", "hippo", "global-e", "globale", "yotpo", "kaltura", "skai", "namogoo", "guesty", "cheq"]
for n in NAMES:
    try:
        r = get(f"https://boards-api.greenhouse.io/v1/boards/{n}/jobs")
        if r.status_code == 200:
            js = r.json().get("jobs", []); il = [x for x in js if ISRAEL.search((x.get("location") or {}).get("name", ""))]
            rec("greenhouse", n, total=len(js), israel=len(il), keys=sorted(js[0].keys()) if js and n == NAMES[0] else None,
                loc=sorted({(x.get("location") or {}).get("name", "") for x in js})[:4] if not il else None)
    except Exception as e: rec("greenhouse", n, err=str(e)[:80])
    for host in ("api.lever.co", "api.eu.lever.co"):
        try:
            r = get(f"https://{host}/v0/postings/{n}?mode=json")
            if r.status_code == 200 and isinstance(r.json(), list) and r.json():
                js = r.json(); il = [x for x in js if ISRAEL.search((x.get("categories") or {}).get("location", ""))]
                rec("lever:" + host, n, total=len(js), israel=len(il))
        except Exception as e: pass
    for v in {n, n.capitalize()}:
        try:
            r = get(f"https://api.ashbyhq.com/posting-api/job-board/{v}")
            if r.status_code == 200:
                js = r.json().get("jobs", [])
                il = [x for x in js if ISRAEL.search(" / ".join([x.get("location") or ""] + [s.get("location", "") for s in x.get("secondaryLocations") or []]))]
                rec("ashby", v, total=len(js), israel=len(il), loc=sorted({x.get("location") or "" for x in js})[:6] if not il else None)
        except Exception as e: pass
for n in ["armis", "Armis", "CyberArk", "CyberArk1", "cyberark", "eToro", "etoro", "Intel", "Dell", "SolarEdge", "Lightricks", "Wiz", "AI21Labs",
          "Tipalti", "PapayaGlobal", "Melio", "Snyk", "VASTData", "Cyera", "Rapyd", "Fiverr", "NICE", "Varonis", "Playtika", "Amdocs", "SQream", "Sapiens",
          "Taboola", "Outbrain", "WSC-Sports", "Lumenis", "Checkmarx", "Imperva", "Similarweb", "Bosch", "Visa", "Booking", "ServiceNow", "Intuit"]:
    try:
        r = get(f"https://api.smartrecruiters.com/v1/companies/{n}/postings?limit=1&country=il")
        if r.status_code == 200 and r.json().get("totalFound"): rec("smartrecruiters", n, israel=r.json().get("totalFound"))
    except Exception as e: pass
for slug in ["fiverr/60.002", "rapyd/73.00E", "SolarEdge/71.00A", "cyera/17.008", "drivenets/72.006", "samsung/D4.005", "mentee_robotics/6A.002", "kaltura/E2.00D"]:
    try:
        r = get(f"https://www.comeet.com/jobs/{slug}")
        m = re.search(r"COMPANY_POSITIONS_DATA\s*=\s*(\[.*?\]);\s*\n", r.text, re.S)
        js = json.loads(m.group(1)) if m else None
        rec("comeet", slug, http=r.status_code, n=len(js) if js is not None else None, keys=sorted(js[0].keys())[:40] if js else None,
            sample={k: js[0].get(k) for k in ("name", "location", "experience_level", "time_updated", "url_comeet_hosted_page", "uid")} if js else r.text[:150])
    except Exception as e: rec("comeet", slug, err=str(e)[:120])
for t, wd, site in [("paloaltonetworks", "wd5", "panwexternalcareers"), ("cisco", "wd5", "Cisco_Careers"), ("intel", "wd1", "External"),
                    ("salesforce", "wd12", "External_Career_Site"), ("dell", "wd1", "External"), ("broadcom", "wd1", "External_Career"),
                    ("motorolasolutions", "wd5", "Careers"), ("cyberark", "wd5", "CyberArk"), ("nvidia", "wd5", "NVIDIAExternalCareerSite"),
                    ("intel", "wd1", "External"), ("mobileye", "wd3", "Mobileye"), ("marvell", "wd1", "MarvellCareers"), ("sap", "wd3", "SAP"),
                    ("checkpoint", "wd1", "CheckPoint"), ("varonis", "wd1", "Varonis"), ("nice", "wd3", "External")]:
    try:
        r = S.post(f"https://{t}.{wd}.myworkdayjobs.com/wday/cxs/{t}/{site}/jobs", json={"appliedFacets": {}, "limit": 20, "offset": 0, "searchText": "Israel"},
                   headers={"Content-Type": "application/json", "Accept": "application/json"}, timeout=40)
        d = r.json() if r.status_code == 200 else {}
        jp = d.get("jobPostings") or []
        rec("workday", f"{t}.{wd}/{site}", http=r.status_code, total=d.get("total"), sample=jp[0] if jp else None,
            facets=[(f.get("facetParameter"), [(v.get("descriptor"), v.get("id")) for v in (f.get("values") or []) if re.search("israel", str(v.get("descriptor")), re.I)]) for f in (d.get("facets") or []) if "ocation" in str(f.get("facetParameter"))][:3])
    except Exception as e: rec("workday", f"{t}.{wd}/{site}", err=str(e)[:120])
try:
    r = get("https://jobs.iai.co.il/wp-content/themes/tyco-wp/assets/json/jobs.json")
    rec("iai", "json", http=r.status_code, ctype=r.headers.get("content-type"), head=r.text[:160], n=len(r.content))
    r = get("https://jobs.iai.co.il/jobs/"); rec("iai", "page", http=r.status_code, urls=sorted(set(re.findall(r"[\w/.:-]*\.json[^\"' ]*", r.text)))[:8], n=len(r.text))
except Exception as e: rec("iai", "json", err=str(e)[:160])
for loc in ("Israel", "Tel Aviv, Israel", "Herzliya, Israel", "Haifa, Israel"):
    try:
        d = get(f"https://apply.careers.microsoft.com/api/pcsx/search?domain=microsoft.com&location={loc}&start=0").json().get("data") or {}
        rec("microsoft", loc, count=d.get("count"), n=len(d.get("positions") or []), keys=sorted(d.keys()))
        if loc == "Israel":
            d2 = get(f"https://apply.careers.microsoft.com/api/pcsx/search?domain=microsoft.com&location={loc}&start=20").json().get("data") or {}
            rec("microsoft", loc + " start=20", n=len(d2.get("positions") or []))
            d3 = get(f"https://apply.careers.microsoft.com/api/pcsx/search?domain=microsoft.com&location={loc}&start=10&num=50").json().get("data") or {}
            rec("microsoft", loc + " start=10&num=50", n=len(d3.get("positions") or []))
    except Exception as e: rec("microsoft", loc, err=str(e)[:120])
try:
    d = get("https://career.mlp.com/api/apply/v2/jobs?domain=mlp.com&location=Tel%20Aviv%2C%20Israel&start=0&num=50").json()
    p = d.get("positions", [])
    rec("millennium", "v2", count=d.get("count"), n=len(p), dates={k: p[0].get(k) for k in p[0] if re.search("date|time|t_|creat|updat|post", k, re.I)} if p else None)
except Exception as e: rec("millennium", "v2", err=str(e)[:120])
for u in ("https://jobs.apple.com/api/v1/search", "https://www.metacareers.com/jobsearch/?offices[0]=Tel%20Aviv%2C%20Israel"):
    try:
        r = get(u); rec("autre", u[:40], http=r.status_code, n=len(r.text))
    except Exception as e: rec("autre", u[:40], err=str(e)[:80])
open("feeds/probe.txt", "w").write("\n".join(out))
