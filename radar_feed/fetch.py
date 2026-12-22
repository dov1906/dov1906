"""Daily job feed for Dov's "Radar emploi Israël".

Runs in GitHub Actions (full internet access) and writes:
  goozali/jobs.json  - filtered Goozali (Airtable) offers
  feeds/ats.json     - Israel offers from public ATS APIs + defense sites
  feeds/status.json  - per-source counts and errors

The evening radar scan reads these files through raw.githubusercontent.com.
"""
import json
import re
import sys
import time
import urllib.parse
from datetime import datetime, timedelta, timezone
from pathlib import Path

import requests

UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0 Safari/537.36")
S = requests.Session()
S.headers.update({"User-Agent": UA, "Accept-Language": "en-US,en;q=0.9"})
NOW = datetime.now(timezone.utc)
STATUS = {}
ROOT = Path(__file__).resolve().parent.parent

ISRAEL = re.compile(r"israel|tel[ -]?aviv|herzliya|ramat[ -]?gan|haifa|yokneam|jerusalem|"
                    r"petah|petach|ra'?anana|netanya|rehovot|hod hasharon|kfar saba|"
                    r"beer[ -]?sheva|caesarea|bnei brak|givatayim|holon|rishon|airport city|"
                    r"modiin|or yehuda|\btlv\b|ha'?shalom|\bil\b", re.I)


def note(name, count=None, error=None):
    STATUS[name] = {"count": count, "error": error}
    print(f"[{name}] count={count} error={error}", flush=True)


# ---------------------------------------------------------------- Goozali
GZ_APP = "appwewqLk7iUY4azc"
GZ_SHARE = "shrQBuWjXd0YgPqV6"
GZ_FIELDS = {"Software Engineering", "Data Science, ML & Algorithms", "Data Engineering",
             "Data Analytics & BI", "Product Management", "Solutions & Sales Engineering",
             "Frontend Development"}
GZ_DAYS = 10


def goozali():
    page = S.get(f"https://airtable.com/embed/{GZ_APP}/{GZ_SHARE}", timeout=60)
    page.raise_for_status()
    html = page.text
    m = re.search(r'urlWithParams["\']?\s*[:=]\s*"([^"]+readSharedViewData[^"]+)"', html)
    if not m:
        m = re.search(r'"(\\?/v0\.3\\?/view\\?/[^"]+readSharedViewData[^"]+)"', html)
    if not m:
        dbg = [f"status={page.status_code} len={len(html)}"]
        for kw in ("readSharedViewData", "urlWithParams", "accessPolicy", "initData", "viw", "requestId"):
            for mm in list(re.finditer(kw, html))[:3]:
                dbg.append(f"--- {kw} @{mm.start()}: " + html[max(0, mm.start() - 150):mm.start() + 400])
        (ROOT / "feeds").mkdir(exist_ok=True)
        (ROOT / "feeds" / "goozali_debug.txt").write_text("\n".join(dbg))
        print("\n".join(dbg)[:6000], flush=True)
        raise RuntimeError("readSharedViewData URL not found in embed page")
    path = m.group(1).encode().decode("unicode_escape").replace("\\/", "/")
    url = urllib.parse.urljoin("https://airtable.com", path)
    u = urllib.parse.urlparse(url)
    q = dict(urllib.parse.parse_qsl(u.query))
    params = json.loads(q.get("stringifiedObjectParams", "{}") or "{}")
    params["shouldUseNestedResponseFormat"] = True
    params["allowMsgpackOfResult"] = False
    q["stringifiedObjectParams"] = json.dumps(params)
    url = urllib.parse.urlunparse(u._replace(query=urllib.parse.urlencode(q)))
    pl = re.search(r'pageLoadId["\']?\s*:\s*"([^"]+)"', html)
    headers = {
        "x-airtable-application-id": GZ_APP,
        "x-requested-with": "XMLHttpRequest",
        "x-time-zone": "Asia/Jerusalem",
        "x-user-locale": "en",
        "Accept": "application/json",
        "Referer": f"https://airtable.com/embed/{GZ_APP}/{GZ_SHARE}",
    }
    if pl:
        headers["x-airtable-page-load-id"] = pl.group(1)
    r = S.get(url, headers=headers, timeout=180)
    if r.status_code != 200:
        raise RuntimeError(f"readSharedViewData HTTP {r.status_code}: {r.text[:300]}")
    ctype = r.headers.get("content-type", "")
    if "msgpack" in ctype:
        import msgpack
        data = msgpack.unpackb(r.content, raw=False, strict_map_key=False)
    else:
        data = r.json()
    table = data["data"]["table"]
    cols = {c["name"]: c for c in table["columns"]}

    def raw(row, name):
        c = cols.get(name)
        return row.get("cellValuesByColumnId", {}).get(c["id"]) if c else None

    def choice(name, v):
        if v is None:
            return ""
        opts = (cols.get(name, {}).get("typeOptions") or {}).get("choices") or {}
        if isinstance(v, list):
            return "/".join((opts.get(x) or {}).get("name", str(x)) for x in v)
        return (opts.get(v) or {}).get("name", str(v))

    out = []
    cutoff = NOW - timedelta(days=GZ_DAYS)
    for row in table["rows"]:
        posted = raw(row, "Posted")
        try:
            pdt = datetime.fromisoformat(str(posted).replace("Z", "+00:00"))
        except Exception:
            continue
        if pdt.tzinfo is None:
            pdt = pdt.replace(tzinfo=timezone.utc)
        if pdt < cutoff:
            continue
        field = choice("Field", raw(row, "Field"))
        if not any(f in field for f in GZ_FIELDS):
            continue
        scope = choice("Scope", raw(row, "Scope"))
        if scope and scope != "Full Time":
            continue
        lang = choice("Language requirement", raw(row, "Language requirement"))
        if lang == "Hebrew":
            continue
        exp = raw(row, "Min Experience (Y)")
        if isinstance(exp, (int, float)) and exp > 5:
            continue
        out.append({
            "id": str(raw(row, "Job ID") or row.get("id")),
            "title": raw(row, "Job Title"),
            "company": raw(row, "Company") if not isinstance(raw(row, "Company"), list)
            else ", ".join(map(str, raw(row, "Company"))),
            "location": choice("Location", raw(row, "Location")),
            "exp": exp,
            "posted": str(posted)[:10],
            "url": raw(row, "Position Link"),
            "field": field,
            "language": lang,
        })
    note("goozali", len(out))
    return out


# ---------------------------------------------------------------- ATS APIs
GREENHOUSE = ["fireblocks", "orcasecurity", "axonius", "bigid", "appsflyer", "riskified", "jfrog",
              "island", "catonetworks", "forter", "payoneer", "yotpo", "similarweb", "taboola",
              "transmitsecurity", "gongio", "sentinellabs", "saltsecurity", "apiiro", "augury",
              "duda", "optimove", "jamf", "elastic", "gitlab", "okta", "zscaler", "datadog",
              "mongodb", "tripactions", "eonio", "nanit", "scaleops", "nift", "connecteam",
              "beyondtrust", "via", "phasev",
              # added 10 Dec. 2026 after probing each board
              "wizinc", "tipaltisolutions", "torq", "nice", "rubrik", "databricks", "stripe", "samsara",
              "figma", "anthropic",
              # added 23 Dec. 2026
              "safebreach", "daylightsecurity", "unframe", "hemispheric", "guidde"]
GREENHOUSE_EU = []
LEVER = ["walkme", "Zadara"]
LEVER_EU = ["mobileye"]
# moonactive (board now empty) and ElevenLabs (no Israel office) removed on 10 Dec. 2026
ASHBY = ["lemonade", "honeybook", "finout", "monday.com", "Irregular", "snyk", "sisense", "redis", "snowflake",
         # added 23 Dec. 2026
         "stigg", "nexxen", "wonderful", "pi-security", "Melio-payments"]
SMARTR = ["Wix2", "CheckPointSoftwareTechnologies2", "kalturainc", "nexarinc", "Armis"]
# Comeet career pages: (display name, slug/uid)
COMEET = [("Fiverr", "fiverr/60.002"), ("Rapyd", "rapyd/73.00E"), ("SolarEdge", "SolarEdge/71.00A"),
          ("Cyera", "cyera/17.008"), ("DriveNets", "drivenets/72.006"), ("Samsung", "samsung/D4.005"),
          ("Mentee Robotics", "mentee_robotics/6A.002"), ("Kaltura", "kaltura/E2.00D"),
          # added 23 Dec. 2026
          ("VAST Data", "vastdata/43.001"), ("Kela Technologies", "kelatechnologies/2A.007"),
          ("ONE ZERO", "onezerobank/36.00A"), ("Ceva", "ceva/76.005"), ("Exodigo", "exodigo/89.005"),
          ("Claroty", "Claroty/F2.004"), ("BioCatch", "biocatch/03.00E"), ("Zero Networks", "zeronetworks/39.00F"),
          ("Riverside", "riverside/66.009"), ("Island", "island/09.00A"), ("Imagen AI", "imagen-ai/78.00F")]
# Recruitee career sites: (display name, subdomain)
RECRUITEE = [("Aikido Security", "aikidosecurity")]
# Company pages without a public API: (display name, page, regular expression of a job link).
# The title comes from the link itself and the city is unknown, so the evening scan always opens the page.
PAGES = [("Upwind", "https://www.upwind.io/careers", r"/careers/(?P<slug>[a-z0-9-]+?)-(?P<id>[0-9a-f]{2}-[0-9a-f]{3})(?=[/?#]|$)"),
         ("Linx Security", "https://www.linx.security/careers", r"/careers/(?P<slug>[a-z0-9-]+?)-(?P<id>[0-9a-f]{2}-[0-9a-f]{3})(?=[/?#]|$)"),
         ("NoTraffic", "https://www.notraffic.com/careers", r"/careers/co/[^/]+/(?P<id>[0-9A-F]{2}\.[0-9A-F]{3})/(?P<slug>[^/?#]+)"),
         ("Nym Health", "https://nym.health/careers/", r"/job/co/(?P<loc>[^/]+)/(?P<id>[0-9A-F]{2}\.[0-9A-F]{3})/(?P<slug>[^/?#]+)"),
         ("AI21 Labs", "https://www.ai21.com/careers/", r"/careers/(?P<slug>[^/?#]+)/(?P<id>[0-9A-F]{2}\.[0-9A-F]{3})")]
# Workday sites: (display name, tenant, data centre, site). Workday limits requests per address: slow pace on purpose.
# Intel's site name is unverified (429 during the 10 Dec. test); Dell and Broadcom were tried and did not answer.
WORKDAY = [("Palo Alto Networks", "paloaltonetworks", "wd5", "panwexternalcareers"),
           ("Cisco", "cisco", "wd5", "Cisco_Careers"),
           ("Salesforce", "salesforce", "wd12", "External_Career_Site"),
           ("Motorola Solutions", "motorolasolutions", "wd5", "Careers"),
           ("Intel", "intel", "wd1", "External")]


def iso_date(s):
    """'December  9, 2026' -> '2026-12-09' (Amazon); anything unreadable -> ''."""
    s = " ".join(str(s or "").split())
    if re.match(r"\d{4}-\d{2}-\d{2}", s):
        return s[:10]
    for fmt in ("%B %d, %Y", "%b %d, %Y"):
        try:
            return datetime.strptime(s, fmt).date().isoformat()
        except ValueError:
            pass
    return ""


def ckey(s):
    return re.sub(r"[^a-z0-9]+", "", s.lower())


def j(url, **kw):
    for attempt in range(4):
        r = S.get(url, timeout=60, **kw)
        if r.status_code != 429:
            break
        time.sleep(15 * (attempt + 1))
    r.raise_for_status()
    return r.json()


def ats():
    jobs = []

    def add(src, company, title, location, url, posted="", jid=""):
        if not title or not ISRAEL.search(location or ""):
            return
        jobs.append({"source": src, "company": company, "title": title.strip(),
                     "location": location, "url": url, "posted": (posted or "")[:10],
                     "id": str(jid)})

    for host, boards in (("boards-api.greenhouse.io", GREENHOUSE),
                         ("boards-api.eu.greenhouse.io", GREENHOUSE_EU)):
        for b in boards:
            try:
                d = j(f"https://{host}/v1/boards/{b}/jobs")
                n0 = len(jobs)
                for x in d.get("jobs", []):
                    add("Greenhouse", b, x.get("title"), (x.get("location") or {}).get("name", ""),
                        x.get("absolute_url"), x.get("updated_at", ""), f"gh-{x.get('id')}")
                note(f"greenhouse:{b}", len(jobs) - n0)
            except Exception as e:
                note(f"greenhouse:{b}", error=str(e)[:120])
    for host, cos in (("api.lever.co", LEVER), ("api.eu.lever.co", LEVER_EU)):
        for c in cos:
            try:
                n0 = len(jobs)
                for x in j(f"https://{host}/v0/postings/{c}?mode=json"):
                    loc = (x.get("categories") or {}).get("location", "")
                    ts = x.get("createdAt")
                    posted = datetime.fromtimestamp(ts / 1000, timezone.utc).isoformat() if ts else ""
                    add("Lever", c, x.get("text"), loc, x.get("hostedUrl"), posted, f"lv-{c}-{x.get('id')}")
                note(f"lever:{c}", len(jobs) - n0)
            except Exception as e:
                note(f"lever:{c}", error=str(e)[:120])
    for c in ASHBY:
        try:
            n0 = len(jobs)
            for x in j(f"https://api.ashbyhq.com/posting-api/job-board/{c}").get("jobs", []):
                locs = " / ".join([x.get("location") or ""] +
                                  [s.get("location", "") for s in x.get("secondaryLocations") or []])
                add("Ashby", c, x.get("title"), locs, x.get("jobUrl"), x.get("publishedAt", ""),
                    f"ab-{c}-{x.get('id')}")
            note(f"ashby:{c}", len(jobs) - n0)
        except Exception as e:
            note(f"ashby:{c}", error=str(e)[:120])
    for c in SMARTR:
        try:
            n0, off = len(jobs), 0
            while True:
                d = j(f"https://api.smartrecruiters.com/v1/companies/{c}/postings?limit=100&offset={off}&country=il")
                for x in d.get("content", []):
                    loc = (x.get("location") or {})
                    add("SmartRecruiters", c, x.get("name"),
                        f"{loc.get('city', '')}, {loc.get('country', '')} israel",
                        f"https://jobs.smartrecruiters.com/{c}/{x.get('id')}", x.get("releasedDate", ""),
                        f"sr-{c}-{x.get('id')}")
                off += 100
                if off >= d.get("totalFound", 0):
                    break
            note(f"smartrecruiters:{c}", len(jobs) - n0)
        except Exception as e:
            note(f"smartrecruiters:{c}", error=str(e)[:120])
    for name, slug in COMEET:
        try:
            n0 = len(jobs)
            html = S.get(f"https://www.comeet.com/jobs/{slug}", timeout=60).text
            m = re.search(r"COMPANY_POSITIONS_DATA\s*=\s*(\[.*?\]);\s*\n", html, re.S)
            if not m:
                raise RuntimeError("COMPANY_POSITIONS_DATA not found")
            for x in json.loads(m.group(1)):
                loc = x.get("location") or {}
                if loc.get("country") != "IL":
                    continue
                add("Comeet", name, x.get("name"), f"{loc.get('name', '')}, {loc.get('city') or ''} Israel",
                    x.get("url_comeet_hosted_page") or x.get("url_active_page") or "",
                    x.get("time_updated", ""), f"cm-{x.get('uid')}")
            note(f"comeet:{name}", len(jobs) - n0)
        except Exception as e:
            note(f"comeet:{name}", error=str(e)[:120])
    for name, sub in RECRUITEE:
        try:
            n0 = len(jobs)
            for x in j(f"https://{sub}.recruitee.com/api/offers/").get("offers", []):
                places = [", ".join(str(l.get(k) or "") for k in ("city", "country")) for l in x.get("locations") or []]
                loc = " / ".join(places) or f"{x.get('city') or ''}, {x.get('country') or ''} {x.get('location') or ''}"
                add("Recruitee", name, x.get("title"), loc, x.get("careers_url"),
                    x.get("published_at") or x.get("created_at") or "", f"rt-{sub}-{x.get('id')}")
            note(f"recruitee:{name}", len(jobs) - n0)
        except Exception as e:
            note(f"recruitee:{name}", error=str(e)[:120])
    for name, page, pattern in PAGES:
        try:
            n0, done = len(jobs), set()
            r = S.get(page, timeout=60)
            r.raise_for_status()
            for href in re.findall(r"""href=["']([^"'<> ]+)["']""", r.text):
                m = re.search(pattern, href)
                if not m or m.group("id") in done:
                    continue
                done.add(m.group("id"))
                place = m.groupdict().get("loc")
                if place and not ISRAEL.search(place):
                    continue
                add("Page", name, urllib.parse.unquote(m.group("slug")).replace("-", " ").title(),
                    "Israel", urllib.parse.urljoin(page, href), "", f"pg-{ckey(name)}-{m.group('id')}")
            if not done:
                raise RuntimeError(f"no job link found ({len(r.text)} characters)")
            note(f"page:{name}", len(jobs) - n0)
        except Exception as e:
            note(f"page:{name}", error=str(e)[:120])
    # Palo Alto Networks: its Workday site refuses most calls (429), its own career site lists the same offers.
    try:
        n0, done = len(jobs), set()
        for p in range(1, 13):
            html = S.get(f"https://jobs.paloaltonetworks.com/en/location/israel-jobs/47263/294640/2?p={p}", timeout=60).text
            found = [h for h in re.findall(r'href="(/en/job/[^"]+)"', html) if h not in done]
            if not found:
                break
            for h in found:
                if h in done:
                    continue
                done.add(h)
                _, _, _, city, slug, *rest = h.split("/")
                add("PaloAlto", "Palo Alto Networks", slug.replace("-", " ").title(), f"{city.replace('-', ' ')}, Israel",
                    f"https://jobs.paloaltonetworks.com{h}", "", f"pan-{rest[-1]}")
            time.sleep(2)
        if not done:
            raise RuntimeError("no job link found")
        note("paloalto-site", len(jobs) - n0)
    except Exception as e:
        note("paloalto-site", error=str(e)[:120])
    for name, tenant, dc, site in WORKDAY:
        try:
            n0, off = len(jobs), 0
            base = f"https://{tenant}.{dc}.myworkdayjobs.com"
            while off < 200:
                for attempt in range(3):   # short on purpose: a refused site must not hold the whole run
                    r = S.post(f"{base}/wday/cxs/{tenant}/{site}/jobs", timeout=60,
                               json={"appliedFacets": {}, "limit": 20, "offset": off, "searchText": "Israel"},
                               headers={"Content-Type": "application/json", "Accept": "application/json"})
                    if r.status_code != 429:
                        break
                    time.sleep(15 * (attempt + 1))
                r.raise_for_status()
                posts = r.json().get("jobPostings") or []
                for x in posts:
                    path = x.get("externalPath") or ""
                    loc = f"{x.get('locationsText', '')} {path.split('/')[2] if path.count('/') > 2 else ''}".replace("-", " ")
                    m = re.search(r"(\d+)\+? Days? Ago", x.get("postedOn") or "")
                    age = int(m.group(1)) + (1 if "+" in (x.get("postedOn") or "") else 0) if m else \
                        (1 if "Yesterday" in (x.get("postedOn") or "") else 0 if "Today" in (x.get("postedOn") or "") else None)
                    posted = (NOW - timedelta(days=age)).isoformat() if age is not None else ""
                    ref = (x.get("bulletFields") or [path.rsplit("_", 1)[-1]])[0]
                    add("Workday", name, x.get("title"), loc, f"{base}/{site}{path}", posted, f"wd-{tenant}-{ref}")
                off += 20
                if len(posts) < 20:
                    break
                time.sleep(4)
            note(f"workday:{name}", len(jobs) - n0)
        except Exception as e:
            note(f"workday:{name}", error=str(e)[:120])
        time.sleep(10)
    # Eightfold pcsx
    for name, host, domain in (("NVIDIA", "jobs.nvidia.com", "nvidia.com"),
                               ("Microsoft", "apply.careers.microsoft.com", "microsoft.com"),
                               ("Qualcomm", "careers.qualcomm.com", "qualcomm.com"),
                               ("PayPal", "paypal.eightfold.ai", "paypal.com")):
        try:
            n0, start = len(jobs), 0
            while start < 600:
                d = j(f"https://{host}/api/pcsx/search?domain={domain}&location=Israel&start={start}")
                pos = (d.get("data") or {}).get("positions") or []
                if not pos:
                    break
                for x in pos:
                    locs = " / ".join(x.get("locations") or []) or "Israel"
                    ts = x.get("postedTs")
                    posted = datetime.fromtimestamp(ts, timezone.utc).isoformat() if ts else ""
                    purl = x.get("positionUrl") or ""
                    if purl.startswith("/"):
                        purl = f"https://{host}{purl}"
                    add(name, name, x.get("name"), locs, purl, posted, f"{name.lower()}-{x.get('id')}")
                start += len(pos)
                time.sleep(0.5)
            note(f"pcsx:{name}", len(jobs) - n0)
        except Exception as e:
            note(f"pcsx:{name}", error=str(e)[:120])
    try:
        n0 = len(jobs)
        d = j("https://career.mlp.com/api/apply/v2/jobs?domain=mlp.com&location=Tel%20Aviv%2C%20Israel&start=0&num=50")
        for x in d.get("positions", []):
            ts = x.get("t_create")
            posted = datetime.fromtimestamp(ts, timezone.utc).isoformat() if isinstance(ts, (int, float)) else ""
            add("Millennium", "Millennium", x.get("name"), x.get("location") or "Tel Aviv, Israel",
                x.get("canonicalPositionUrl"), posted, f"mlp-{x.get('id')}")
        note("millennium", len(jobs) - n0)
    except Exception as e:
        note("millennium", error=str(e)[:120])
    try:
        n0, off = len(jobs), 0
        while off < 500:
            d = j(f"https://www.amazon.jobs/en/search.json?base_query=&loc_query=Israel&country=ISR"
                  f"&result_limit=100&offset={off}&sort=recent")
            js = d.get("jobs", [])
            if not js:
                break
            for x in js:
                add("Amazon", x.get("company_name") or "Amazon", x.get("title"),
                    f"{x.get('city', '')}, Israel", "https://www.amazon.jobs" + (x.get("job_path") or ""),
                    iso_date(x.get("posted_date", "")), f"amazon-{x.get('id_icims')}")
            off += 100
        note("amazon", len(jobs) - n0)
    except Exception as e:
        note("amazon", error=str(e)[:120])
    # Defense
    try:
        n0 = len(jobs)
        for x in j("https://elbitsystemscareer.com/cron/jobs.json"):
            add("Elbit", "Elbit Systems", x.get("jobTitle"), f"{x.get('area', '')} Israel",
                f"https://elbitsystemscareer.com/job/?jid={x.get('jobId')}", x.get("openDate", ""),
                f"el-{x.get('jobId')}")
        note("elbit", len(jobs) - n0)
    except Exception as e:
        note("elbit", error=str(e)[:120])
    # IAI (jobs.iai.co.il) answers scripts with an anti-bot page since Dec. 2026: source removed.
    # IAI offers still reach the radar through Job Radar and Goozali.
    return jobs


def main():
    (ROOT / "goozali").mkdir(exist_ok=True)
    (ROOT / "feeds").mkdir(exist_ok=True)
    try:
        gz = goozali()
        (ROOT / "goozali" / "jobs.json").write_text(json.dumps(
            {"generated": NOW.isoformat(), "count": len(gz), "jobs": gz}, ensure_ascii=False, indent=1))
    except Exception as e:
        note("goozali", error=f"{type(e).__name__}: {str(e)[:200]}")
    a = ats()
    (ROOT / "feeds" / "ats.json").write_text(json.dumps(
        {"generated": NOW.isoformat(), "count": len(a), "jobs": a}, ensure_ascii=False, indent=1))
    (ROOT / "feeds" / "status.json").write_text(json.dumps(
        {"generated": NOW.isoformat(), "sources": STATUS}, ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
