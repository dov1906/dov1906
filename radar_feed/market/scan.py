"""Whole-market job scan for Israel, straight from the companies' own career pages.

Runs in GitHub Actions. Reads radar_feed/market/boards.json (known career boards) and seeds.json
(company names and career pages to look up), finds new boards by itself, then reads every board and writes:
  feeds/market.json         open software offers in Israel, with the years of experience found in the text
  feeds/market_status.json  what was read, what could not be read, and why
Only public job-board APIs and public career pages are read. robots.txt is respected on company sites,
a refusal (401, 403, 429) is recorded and never worked around.
"""
import csv
import html as H
import io
import json
import os
import re
import sys
import threading
import time
import urllib.parse as U
import urllib.robotparser
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

import requests

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
sys.path.insert(0, str(HERE.parent))
import fetch as BASE  # noqa: E402  (lists of boards of the daily feed, Israel regular expression)

NOW = datetime.now(timezone.utc)
UA = "jobs-feed/1.0 (python-requests)"
ISRAEL = BASE.ISRAEL
STATUS, JOBS, LOCK = {}, {}, threading.Lock()
T0 = time.time()
BUDGET = 40 * 60          # seconds: stop starting new work after this


def log(*a):
    print(*a, flush=True)


# ---------------------------------------------------------------- HTTP, polite per host
_host, _loc = {}, threading.local()


def session():
    if not hasattr(_loc, "s"):
        _loc.s = requests.Session()
        _loc.s.headers.update({"User-Agent": UA, "Accept-Language": "en-US,en;q=0.9"})
    return _loc.s


def gate(host):
    with LOCK:
        return _host.setdefault(host, {"sem": threading.Semaphore(4), "off": 0})


def get(url, method="GET", tries=2, timeout=25, **kw):
    host = U.urlparse(url).hostname or ""
    g = gate(host)
    if g["off"] >= 4:                                     # this host refused several times: leave it alone
        raise RuntimeError("host refuses, skipped")
    with g["sem"]:
        for a in range(tries):
            r = session().request(method, url, timeout=timeout, **kw)
            if r.status_code == 429 and a + 1 < tries:
                time.sleep(12)
                continue
            break
        if r.status_code in (401, 403, 429):
            g["off"] += 1
        time.sleep(0.12)
    r.raise_for_status()
    return r


_robots = {}


def allowed(url):
    p = U.urlparse(url)
    base = f"{p.scheme}://{p.netloc}"
    if base not in _robots:
        rp = urllib.robotparser.RobotFileParser()
        try:
            r = session().get(base + "/robots.txt", timeout=12)
            rp.parse(r.text.splitlines() if r.status_code == 200 else [])
        except Exception:
            rp.parse([])
        _robots[base] = rp
    return _robots[base].can_fetch(UA, url)


# ---------------------------------------------------------------- text of an offer
DEV = re.compile(r"front.?end|software|developer|programmer|back-?end|full.?stack|\bmobile\b|android|\bios\b|devops|"
                 r"\bsre\b|platform|infrastructure|\binfra\b|cloud|firmware|embedded|c\+\+|python|\bjava\b|golang|\bgo\b|"
                 r"\brust\b|kotlin|node|machine learning|\bml\b|mlops|\bai\b|llm|deep learning|computer vision|\bnlp\b|"
                 r"forward deployed|technical staff|real.?time|kernel|linux|compiler|low.?level|algorithm|research|"
                 r"r&d|systems?\b|engineer|graduate|\bsw\b|\bswe\b|\bsde\b|מפתח|תוכנה|מהנדס", re.I)
SENIOR = re.compile(r"\b(lead|leader|staff|principal|head|manager|director|vp|chief|architect|intern|"
                    r"internship|student|counsel|designer|marketing|sales|recruiter|accountant|finance|analyst)\b", re.I)
YEARS = re.compile(r"(?:(?:at least|minimum(?: of)?|over|more than)\s+)?\b(\d{1,2}|one|two|three|four|five|six|seven|eight|ten)"
                   r"\s*(?:\+|plus|or more)?\s*(?:(?:-|–|—|to)\s*(\d{1,2})\s*\+?)?\s*(?:\(\w+\)\s*)?\+?\s*(?:years?|yrs?)\b", re.I)
WORD = dict(one=1, two=2, three=3, four=4, five=5, six=6, seven=7, eight=8, ten=10)


def plain(s):
    s = H.unescape(H.unescape(str(s or "")))
    s = re.sub(r"<(br|/p|/li|/div|/h\d)[^>]*>", "\n", s, flags=re.I)
    s = re.sub(r"<[^>]+>", " ", s)
    return re.sub(r"[ \t\xa0]+", " ", s)


def digest(text):
    """Years asked for, a few short extracts, and whether Hebrew is mentioned."""
    t = plain(text)
    ys, cut = [], []
    for m in YEARS.finditer(t):
        a = m.group(1).lower()
        n = WORD.get(a) or (int(a) if a.isdigit() else 0)
        if not 0 < n <= 15:
            continue
        ctx = t[max(0, m.start() - 70):m.end() + 90].replace("\n", " ")
        if not re.search(r"experien|background|develop|engineer|industry|hands|working|as an?\b|programming|building|"
                         r"degree|track record", ctx, re.I):
            continue
        ys.append([n, int(m.group(2)) if m.group(2) else None])
        if len(cut) < 4:
            cut.append(re.sub(r"\s+", " ", t[max(0, m.start() - 15):m.end() + 75]).strip())
    heb = re.search(r"[^.\n]{0,50}\bhebrew\b[^.\n]{0,40}", t, re.I)
    return {"y": ys[:6], "x": cut, "heb": heb.group(0).strip() if heb else "", "len": len(t),
            "junior": bool(re.search(r"\b(new grad|recent graduate|junior|entry.level|no experience|0-2 years)\b", t, re.I))}


# offers that can be done from Israel without naming it: "w" = whole world or EMEA written, "v" = only "remote"
WIDE = re.compile(r"\b(anywhere|world.?wide|global(?:ly)?|emea|middle east|all locations|any location|international)\b", re.I)
BARE = re.compile(r"^[\s/,|()-]*(?:fully |100% )?remote(?: first| only|ly)?[\s/,|()-]*(?:(?:fully |100% )?remote[\s/,|()-]*)*$", re.I)
REMOTE = {}


def add_remote(src, company, title, loc, url, posted, jid, text):
    if not DEV.search(title) or SENIOR.search(title) or re.search(r"\b(senior|sr\.?|expert)\b", title, re.I):
        return
    kind = "w" if WIDE.search(loc) else "v" if BARE.match(loc) else ""
    if not kind:
        return
    j = {"src": src, "co": company, "t": title, "loc": re.sub(r"\s+", " ", loc)[:90], "url": url, "rem": kind,
         "posted": str(posted or "")[:10], "id": f"{src}:{jid or url}"}
    if text:
        j.update(digest(text))
        w = re.search(r"[^.\n]{0,80}\b(?:israel|emea|anywhere in the world|worldwide|work from anywhere|UTC ?[+-]\d|GMT ?[+-]\d|"
                      r"time ?zones?)\b[^.\n]{0,80}", plain(text), re.I)
        j["where"] = w.group(0).strip() if w else ""
    if any(y[0] > 4 for y in j.get("y", [])[:1]):
        return
    with LOCK:
        REMOTE[j["id"]] = j


def add(src, company, title, loc, url, posted="", jid="", text=None):
    title = re.sub(r"\s+", " ", str(title or "")).strip()
    if not title or not url:
        return None
    if not ISRAEL.search(loc or ""):
        add_remote(src, company, title, loc or "", url, posted, jid, text)
        return None
    j = {"src": src, "co": company, "t": title, "loc": re.sub(r"\s+", " ", loc)[:90], "url": url,
         "posted": str(posted or "")[:10], "id": f"{src}:{jid or url}"}
    if text:
        j.update(digest(text))
    with LOCK:
        JOBS[j["id"]] = j
    return j


def note(key, count=None, total=None, error=None):
    with LOCK:
        STATUS[key] = {k: v for k, v in (("il", count), ("all", total), ("error", error)) if v is not None}


# ---------------------------------------------------------------- readers, one per recruiting tool
def r_greenhouse(b):
    d = get(f"https://boards-api.greenhouse.io/v1/boards/{b}/jobs?content=true", timeout=60).json().get("jobs", [])
    n = 0
    for x in d:
        loc = (x.get("location") or {}).get("name", "") + " / " + " / ".join(
            o.get("location") or o.get("name") or "" for o in x.get("offices") or [])
        n += bool(add("greenhouse", b, x.get("title"), loc, x.get("absolute_url"),
                      x.get("first_published") or x.get("updated_at"), f"{b}:{x.get('id')}", x.get("content")))
    return n, len(d)


def r_lever(b, host="api.lever.co"):
    d = get(f"https://{host}/v0/postings/{b}?mode=json", timeout=60).json()
    n = 0
    for x in d:
        c = x.get("categories") or {}
        loc = " / ".join([c.get("location") or ""] + list(c.get("allLocations") or []))
        ts = x.get("createdAt")
        text = (x.get("descriptionPlain") or "") + "\n" + "\n".join(
            f"{l.get('text')}\n{l.get('content')}" for l in x.get("lists") or []) + "\n" + (x.get("additionalPlain") or "")
        n += bool(add("lever", b, x.get("text"), loc, x.get("hostedUrl"),
                      datetime.fromtimestamp(ts / 1000, timezone.utc).isoformat() if ts else "", f"{b}:{x.get('id')}", text))
    return n, len(d)


def r_lever_eu(b):
    return r_lever(b, "api.eu.lever.co")


def r_ashby(b):
    d = get(f"https://api.ashbyhq.com/posting-api/job-board/{U.quote(b)}", timeout=60).json().get("jobs", [])
    n = 0
    for x in d:
        a = ((x.get("address") or {}).get("postalAddress") or {}).get("addressCountry") or ""
        loc = " / ".join([x.get("location") or "", a] + [s.get("location", "") for s in x.get("secondaryLocations") or []])
        n += bool(add("ashby", b, x.get("title"), loc, x.get("jobUrl"), x.get("publishedAt"), f"{b}:{x.get('id')}",
                      x.get("descriptionPlain") or x.get("descriptionHtml")))
    return n, len(d)


def r_smartrecruiters(b):
    n, off, tot = 0, 0, 0
    while True:
        d = get(f"https://api.smartrecruiters.com/v1/companies/{b}/postings?limit=100&offset={off}&country=il").json()
        tot = d.get("totalFound", 0)
        for x in d.get("content", []):
            loc, text = x.get("location") or {}, None
            if DEV.search(x.get("name") or "") and not SENIOR.search(x.get("name") or ""):
                try:
                    s = get(f"https://api.smartrecruiters.com/v1/companies/{b}/postings/{x.get('id')}").json()
                    text = "\n".join(str(v.get("text") or "") for v in ((s.get("jobAd") or {}).get("sections") or {}).values())
                except Exception:
                    pass
            n += bool(add("smartrecruiters", b, x.get("name"), f"{loc.get('city', '')}, Israel",
                          f"https://jobs.smartrecruiters.com/{b}/{x.get('id')}", x.get("releasedDate"), f"{b}:{x.get('id')}", text))
        off += 100
        if off >= tot:
            return n, tot


def r_workable(b):
    d = get(f"https://apply.workable.com/api/v1/widget/accounts/{b}?details=true").json()
    n = 0
    for x in d.get("jobs", []):
        loc = ", ".join(str(x.get(k) or "") for k in ("city", "state", "country"))
        n += bool(add("workable", d.get("name") or b, x.get("title"), loc, x.get("url") or x.get("shortlink"),
                      x.get("published_on") or x.get("created_at"), f"{b}:{x.get('shortcode')}", x.get("description")))
    return n, len(d.get("jobs", []))


def r_recruitee(b):
    d = get(f"https://{b}.recruitee.com/api/offers/").json().get("offers", [])
    n = 0
    for x in d:
        loc = " / ".join(", ".join(str(l.get(k) or "") for k in ("city", "country")) for l in x.get("locations") or []) \
            or f"{x.get('city') or ''}, {x.get('country') or ''}"
        n += bool(add("recruitee", b, x.get("title"), loc, x.get("careers_url"), x.get("published_at") or x.get("created_at"),
                      f"{b}:{x.get('id')}", (x.get("description") or "") + (x.get("requirements") or "")))
    return n, len(d)


def r_bamboohr(b):
    d = get(f"https://{b}.bamboohr.com/careers/list").json().get("result", [])
    n = 0
    for x in d:
        l = x.get("location") or {}
        a = x.get("atsLocation") or {}
        loc = ", ".join(str(v or "") for v in (l.get("city"), l.get("state"), a.get("city"), a.get("country")))
        text = None
        if ISRAEL.search(loc) and DEV.search(x.get("jobOpeningName") or ""):
            try:
                text = get(f"https://{b}.bamboohr.com/careers/{x.get('id')}/detail").json()["result"]["jobOpening"]["description"]
            except Exception:
                pass
        n += bool(add("bamboohr", b, x.get("jobOpeningName"), loc, f"https://{b}.bamboohr.com/careers/{x.get('id')}", "",
                      f"{b}:{x.get('id')}", text))
    return n, len(d)


def comeet_json(page, var):
    m = re.search(var + r"\s*=\s*(\[.*?\]|\{.*?\});\s*\n", page, re.S)
    return json.loads(m.group(1)) if m else None


def r_comeet(b):
    page = get(f"https://www.comeet.com/jobs/{b}", timeout=40).text
    d = comeet_json(page, "COMPANY_POSITIONS_DATA")
    if d is None:
        raise RuntimeError("no positions on the page")
    n = 0
    for x in d:
        l = x.get("location") or {}
        if l.get("country") not in ("IL", None, ""):
            continue
        name = x.get("company_name") or b.split("/")[0]
        url = x.get("url_comeet_hosted_page") or x.get("url_active_page") or ""
        text = "\n".join(str(v.get("value") or "") for v in (x.get("custom_fields") or {}).get("details") or x.get("details") or []
                         if isinstance(v, dict))
        if not text and url and DEV.search(x.get("name") or "") and not SENIOR.search(x.get("name") or ""):
            try:
                p = get(url).text
                p = re.sub(r"<(script|style)(?![^>]*json)[^>]*>.*?</\1>", " ", p, flags=re.S | re.I)
                text = p
            except Exception:
                pass
        n += bool(add("comeet", name, x.get("name"), f"{l.get('name') or ''}, {l.get('city') or ''} Israel", url,
                      x.get("time_updated"), x.get("uid"), text))
    return n, len(d)


def r_workday(b):
    name, tenant, dc, site = b.split("|")
    base, n, off, tot = f"https://{tenant}.{dc}.myworkdayjobs.com", 0, 0, 0
    while off < 200:
        d = get(f"{base}/wday/cxs/{tenant}/{site}/jobs", "POST", tries=3, timeout=40,
                json={"appliedFacets": {}, "limit": 20, "offset": off, "searchText": "Israel"},
                headers={"Accept": "application/json"}).json()
        posts = d.get("jobPostings") or []
        tot = max(tot, d.get("total") or 0)
        for x in posts:
            path = x.get("externalPath") or ""
            loc = f"{x.get('locationsText', '')} {path.split('/')[2] if path.count('/') > 2 else ''}".replace("-", " ")
            title, text = x.get("title") or "", None
            if ISRAEL.search(loc) and DEV.search(title) and not SENIOR.search(title):
                try:
                    text = get(f"{base}/wday/cxs/{tenant}/{site}{path}").json()["jobPostingInfo"]["jobDescription"]
                except Exception:
                    pass
            po = x.get("postedOn") or ""
            m = re.search(r"(\d+)\+? Days? Ago", po)
            age = int(m.group(1)) if m else 1 if "Yesterday" in po else 0 if "Today" in po else None
            n += bool(add("workday", name, title, loc, f"{base}/{site}{path}",
                          (NOW - timedelta(days=age)).isoformat() if age is not None else "",
                          f"{tenant}:{(x.get('bulletFields') or [path])[0]}", text))
        off += 20
        if len(posts) < 20:
            break
        time.sleep(1.5)
    return n, tot


def r_oracle(b):
    name, host, site = b.split("|")
    base, n, off, tot = f"https://{host}/hcmRestApi/resources/latest", 0, 0, 0
    while off < 200:
        q = (f"{base}/recruitingCEJobRequisitions?onlyData=true&expand=requisitionList.secondaryLocations"
             f"&finder=findReqs;siteNumber={site},limit=25,offset={off},keyword=Israel,sortBy=POSTING_DATES_DESC")
        it = (get(q, timeout=40).json().get("items") or [{}])[0]
        rl = it.get("requisitionList") or []
        tot = it.get("TotalJobsCount") or 0
        for x in rl:
            loc = " / ".join([x.get("PrimaryLocation") or ""] + [s.get("Name") or "" for s in x.get("secondaryLocations") or []])
            title, text = x.get("Title") or "", None
            if ISRAEL.search(loc) and DEV.search(title) and not SENIOR.search(title):
                try:
                    i = get(f"{base}/recruitingCEJobRequisitionDetails?expand=all&onlyData=true&finder=ById;"
                            f"Id=%22{x.get('Id')}%22,siteNumber={site}").json()["items"][0]
                    text = "\n".join(str(i.get(k) or "") for k in i if k.startswith("External"))
                except Exception:
                    pass
            n += bool(add("oracle", name, title, loc, f"https://{host}/hcmUI/CandidateExperience/en/sites/{site}/job/{x.get('Id')}",
                          x.get("PostedDate"), f"{name}:{x.get('Id')}", text))
        off += 25
        if len(rl) < 25:
            break
    return n, tot


def r_eightfold(b):
    name, host, domain = b.split("|")
    n, start, tot = 0, 0, 0
    while start < 600:
        d = get(f"https://{host}/api/pcsx/search?domain={domain}&location=Israel&start={start}", timeout=40).json().get("data") or {}
        pos = d.get("positions") or []
        tot = d.get("count") or tot
        for x in pos:
            title, text = x.get("name") or "", None
            if DEV.search(title) and not SENIOR.search(title):
                try:
                    q = get(f"https://{host}/api/pcsx/position_details?position_id={x.get('id')}&domain={domain}&hl=en").json()
                    text = (q.get("data") or {}).get("jobDescription")
                except Exception:
                    pass
            u, ts = x.get("positionUrl") or "", x.get("postedTs")
            n += bool(add("eightfold", name, title, " / ".join(x.get("locations") or []) or "Israel",
                          f"https://{host}{u}" if u.startswith("/") else u,
                          datetime.fromtimestamp(ts, timezone.utc).isoformat() if ts else "", f"{name}:{x.get('id')}", text))
        if not pos:
            break
        start += len(pos)
    return n, tot


READ = {k[2:]: v for k, v in list(globals().items()) if k.startswith("r_")}

# ---------------------------------------------------------------- finding boards
SIG = [("greenhouse", r"(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io/(?:embed/job_(?:board|app)(?:/js)?\?(?:[^\"' ]*&)?for=)?([A-Za-z0-9_-]{2,40})"),
       ("greenhouse", r"boards-api\.greenhouse\.io/v1/boards/([A-Za-z0-9_-]{2,40})"),
       ("lever_eu", r"jobs\.eu\.lever\.co/([A-Za-z0-9_.-]{2,40})"),
       ("lever", r"(?:jobs|api)\.lever\.co/(?:v0/postings/)?([A-Za-z0-9_.-]{2,40})"),
       ("ashby", r"jobs\.ashbyhq\.com/([A-Za-z0-9_.%-]{2,40})"),
       ("ashby", r"api\.ashbyhq\.com/posting-api/job-board/([A-Za-z0-9_.%-]{2,40})"),
       ("smartrecruiters", r"(?:careers|jobs)\.smartrecruiters\.com/([A-Za-z0-9_-]{2,60})"),
       ("workable", r"apply\.workable\.com/([a-z0-9_-]{2,40})"),
       ("recruitee", r"https?://([a-z0-9-]{2,40})\.recruitee\.com"),
       ("bamboohr", r"https?://([a-z0-9-]{2,40})\.bamboohr\.com"),
       ("comeet", r"comeet\.com?/jobs/([A-Za-z0-9_.-]+/[0-9A-F]{2}\.[0-9A-F]{3})")]
NOISE = {"embed", "api", "j", "o", "v0", "v1", "www", "static", "jobs", "job", "careers", "app", "resources", "help", "oneclick-ui",
         "companies", "assets", "js", "css", "sr-jobs"}
WDAY = re.compile(r"https?://([a-z0-9_-]+)\.(wd\d+)\.myworkdayjobs\.com/(?:[a-z]{2}-[A-Z]{2}/)?([A-Za-z0-9_-]+)")


def signatures(text, name=""):
    out = set()
    for ats, rx in SIG:
        for m in re.findall(rx, text):
            v = U.unquote(m).rstrip(".")
            if v.lower() not in NOISE:
                out.add((ats, v.lower() if ats in ("greenhouse", "workable", "recruitee", "bamboohr") else v))
    for t, dc, site in WDAY.findall(text):
        if site.lower() not in ("wday", "en-us"):
            out.add(("workday", f"{name or t}|{t}|{dc}|{site}"))
    m = re.search(r"company[-_]?uid[\"'\s:=]+[\"']([0-9A-F]{2}\.[0-9A-F]{3})", text, re.I)
    if m:
        out.add(("comeet", f"{re.sub(r'[^a-z0-9]+', '', (name or 'x').lower()) or 'x'}/{m.group(1)}"))
    return out


PATHS = ("/careers", "/careers/", "/jobs", "/company/careers", "/about/careers", "/career", "/join-us")
CO = re.compile(r"href=[\"']([^\"' ]*/co/([a-z0-9-]+)/([0-9A-F]{2}\.[0-9A-F]{3})/([a-z0-9-]+)[^\"' ]*)[\"']", re.I)


def look(entry):
    """entry: a career page address, or a bare domain. Returns the boards found on the page."""
    name = entry.get("name") or ""
    urls = [entry["url"]] if entry.get("url") else [f"https://www.{entry['domain']}{p}" for p in PATHS]
    err = "nothing found"
    for u in urls:
        try:
            if not allowed(u):
                err = "robots.txt says no"
                continue
            g = gate(U.urlparse(u).hostname or "")
            with g["sem"]:
                r = session().get(u, timeout=18)
            if r.status_code != 200:
                err = f"HTTP {r.status_code}"
                if r.status_code in (401, 403, 429):
                    break
                continue
            found = signatures(r.text, name)
            pos = {m[2]: m for m in CO.findall(r.text)}
            if pos:                                      # Comeet offers shown on the company's own site
                k = 0
                for href, place, uid, slug in pos.values():
                    link = U.urljoin(r.url, H.unescape(href))
                    title = slug.replace("-", " ").title()
                    text = None
                    if DEV.search(title) and not SENIOR.search(title) and allowed(link):
                        try:
                            text = session().get(link, timeout=18).text
                            text = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", text, flags=re.S | re.I)
                        except Exception:
                            pass
                    k += bool(add("site", name, title, f"{place.replace('-', ' ')}, " + ("Israel" if not re.search(
                        r"usa|new-york|london|uk|boston|germany|india|spain|france|poland|ukraine|canada|singapore|japan|remote-us", place) else ""),
                        link, "", uid, text))
                note(f"site:{name}", k, len(pos))
                return found, "site"
            if found:
                return found, "ok"
            err = f"page read, no known recruiting tool ({r.url[:80]})"
        except Exception as e:
            err = type(e).__name__
    return set(), err


def slugs(name):
    w = re.findall(r"[a-z0-9]+", name.lower())
    if not w:
        return []
    out = ["".join(w)]
    if len(w) > 1:
        out.append("-".join(w))
        if w[-1] in ("security", "ai", "labs", "health", "io", "cyber", "technologies", "software", "medical"):
            out.append("".join(w[:-1]))
    return [s for s in dict.fromkeys(out) if len(s) > 2]


def load(name, default):
    try:
        return json.loads((HERE / name).read_text())
    except Exception:
        return default


def main():
    boards = load("boards.json", {})
    seeds = load("seeds.json", {"names": [], "pages": [], "boards": {}})
    tried = load("tried.json", {})
    known = {(a, b) for a, l in boards.items() for b in l} | {(a, b) for a, l in seeds.get("boards", {}).items() for b in l}
    for b in BASE.GREENHOUSE: known.add(("greenhouse", b.lower()))
    for b in BASE.LEVER: known.add(("lever", b))
    for b in BASE.LEVER_EU: known.add(("lever_eu", b))
    for b in BASE.ASHBY: known.add(("ashby", b))
    for b in BASE.SMARTR: known.add(("smartrecruiters", b))
    for _, b in BASE.COMEET: known.add(("comeet", b))
    for _, b in BASE.RECRUITEE: known.add(("recruitee", b))
    for t in BASE.WORKDAY: known.add(("workday", "|".join(t)))
    start = set(known)
    leads, companies = [], {}

    # public lists of Israeli offers: used to find companies and their official career boards
    try:
        hd = {"Authorization": "Bearer " + os.environ["GITHUB_TOKEN"]} if os.environ.get("GITHUB_TOKEN") else {}
        repo = "mluggy/techmap"
        br = session().get(f"https://api.github.com/repos/{repo}", headers=hd, timeout=30).json().get("default_branch", "main")
        tree = session().get(f"https://api.github.com/repos/{repo}/git/trees/{br}?recursive=1", headers=hd, timeout=30).json()
        files = [x["path"] for x in tree.get("tree", []) if x["path"].endswith(".csv")]
        rows, head = 0, None
        for f in files:
            for row in csv.DictReader(io.StringIO(session().get(
                    f"https://raw.githubusercontent.com/{repo}/{br}/{U.quote(f)}", timeout=60).content.decode("utf-8-sig"))):
                head, rows = list(row), rows + 1
                u, c = row.get("url") or "", row.get("company") or ""
                companies.setdefault(c, set()).add(u)
                leads.append({"src": "list1", "co": c, "t": row.get("title") or "", "loc": row.get("city") or "",
                              "url": u, "level": row.get("level") or "", "posted": row.get("updated") or "", "cat": f})
        note("list1", rows)
        STATUS["list1"]["head"], STATUS["list1"]["files"] = head, files[:40]
    except Exception as e:
        note("list1", error=str(e)[:150])
    try:
        d = session().get("https://raw.githubusercontent.com/Elichaiza/job-radar/main/docs/data/jobs.json", timeout=60).json()
        d = d if isinstance(d, list) else d.get("jobs", [])
        for x in d:
            companies.setdefault(str(x.get("company") or ""), set()).add(x.get("url") or "")
            leads.append({"src": "list2", "co": x.get("company") or "", "t": x.get("title") or "", "loc": x.get("location") or "",
                          "url": x.get("url") or "", "level": x.get("years"), "posted": x.get("posted") or ""})
        note("list2", len(d))
    except Exception as e:
        note("list2", error=str(e)[:150])
    for c, us in companies.items():
        known |= signatures("\n".join(us), c)
    log("boards known", len(start), "with public lists", len(known), "companies", len(companies), "leads", len(leads))

    # career pages of companies without a known board
    fresh = (NOW - timedelta(days=14)).date().isoformat()
    pages = [p for p in seeds.get("pages", [])]
    have = {re.sub(r"[^a-z0-9]", "", x.lower()) for a, b in known for x in ([b.split("|")[0], b.split("/")[0]])}
    ATSHOST = re.compile(r"greenhouse|lever\.co|ashbyhq|smartrecruiters|workable|recruitee|bamboohr|comeet|myworkday|linkedin|"
                         r"facebook|google\.com|forms|oraclecloud|eightfold|icims|jobvite|notion|breezy|teamtailor|personio")
    for c, us in companies.items():
        if re.sub(r"[^a-z0-9]", "", c.lower()) in have:
            continue
        hosts = {U.urlparse(u).netloc for u in us if u and not ATSHOST.search(u)}
        for h in list(hosts)[:1]:
            u = next(x for x in us if U.urlparse(x).netloc == h)
            m = re.match(r"https?://[^/]+/[^?#]*?(?:careers?|jobs?|positions?|join)[^/?#]*", u, re.I)
            pages.append({"name": c, "url": m.group(0) if m else f"https://{h}/careers"})
    sites = load("sites.json", {})
    todo = [p for p in pages if tried.get("page:" + (p.get("url") or p.get("domain")), "") < fresh]
    todo += [{"name": n, "url": u} for u, n in sites.items() if u not in {p.get("url") for p in todo}]
    results = {}

    def job(p):
        if time.time() - T0 > BUDGET * 0.45:
            return
        f, e = look(p)
        k = p.get("url") or p.get("domain")
        with LOCK:
            results[k] = {"name": p.get("name"), "found": sorted(map(list, f)), "why": e}
            if e == "site":
                sites[p.get("url") or p.get("domain")] = p.get("name") or ""
            known.update(f)
    with ThreadPoolExecutor(24) as ex:
        list(ex.map(job, todo))
    log("pages looked at", len(results), "boards now", len(known), "t", int(time.time() - T0))

    # names tried against the public APIs, once a month
    old = (NOW - timedelta(days=30)).date().isoformat()
    names = [n for n in dict.fromkeys(seeds.get("names", []) + sorted(c for c in companies if c and len(c) < 40))
             if tried.get("name:" + n, "") < old]
    today = NOW.date().isoformat()

    def guess(n):
        if time.time() - T0 > BUDGET * 0.6:
            return
        for s in slugs(n):
            for ats, url in (("greenhouse", f"https://boards-api.greenhouse.io/v1/boards/{s}"),
                             ("ashby", f"https://api.ashbyhq.com/posting-api/job-board/{s}"),
                             ("lever", f"https://api.lever.co/v0/postings/{s}?mode=json&limit=1")):
                if (ats, s) in known:
                    continue
                try:
                    g = gate(U.urlparse(url).hostname)
                    with g["sem"]:
                        r = session().get(url, timeout=20)
                        time.sleep(0.05)
                    if r.status_code == 200 and len(r.content) > 5:
                        with LOCK:
                            known.add((ats, s))
                except Exception:
                    pass
        with LOCK:
            tried["name:" + n] = today
    with ThreadPoolExecutor(12) as ex:
        list(ex.map(guess, names))
    log("names tried", len(names), "boards now", len(known), "t", int(time.time() - T0))

    def read(x):
        ats, b = x
        if ats not in READ:
            return
        if time.time() - T0 > BUDGET:
            note(f"{ats}:{b}", error="no time left")
            return
        try:
            n, tot = READ[ats](b)
            note(f"{ats}:{b}", n, tot)
        except Exception as e:
            note(f"{ats}:{b}", error=f"{type(e).__name__}: {str(e)[:110]}")
    with ThreadPoolExecutor(20) as ex:
        list(ex.map(read, sorted(known)))
    log("offers in Israel", len(JOBS), "t", int(time.time() - T0))

    # companies that hire everywhere: their board is looked for on the three usual tools, 404 means "not there"
    rem = {}

    def read_remote(x):
        a, b = x
        if x in known or time.time() - T0 > BUDGET:
            return
        try:
            _, tot = READ[a](b)
            if tot:
                rem[f"{a}:{b}"] = tot
        except Exception:
            pass
    with ThreadPoolExecutor(20) as ex:
        list(ex.map(read_remote, [(a, b) for b in seeds.get("remote", []) for a in ("greenhouse", "ashby", "lever")]))
    log("remote boards", len(rem), "offers", len(REMOTE), "t", int(time.time() - T0))

    # keep what has offers in Israel, or was given by hand; forget pages for two weeks once a board is found
    keep = {}
    for a, b in known:
        s = STATUS.get(f"{a}:{b}", {})
        if s.get("il") or (a, b) in start:
            keep.setdefault(a, []).append(b)
    (HERE / "boards.json").write_text(json.dumps({a: sorted(l) for a, l in sorted(keep.items())}, indent=0, ensure_ascii=False))
    (HERE / "sites.json").write_text(json.dumps(sites, indent=0, sort_keys=True, ensure_ascii=False))
    for k, v in results.items():
        if v["found"] or "no known" not in v["why"]:
            tried["page:" + k] = today
    (HERE / "tried.json").write_text(json.dumps(tried, indent=0, sort_keys=True, ensure_ascii=False))
    out = [j for j in JOBS.values() if DEV.search(j["t"])]
    (ROOT / "feeds").mkdir(exist_ok=True)
    (ROOT / "feeds" / "market.json").write_text(json.dumps(
        {"generated": NOW.isoformat(), "all": len(JOBS), "jobs": sorted(out, key=lambda j: j["id"]),
         "remote": sorted(REMOTE.values(), key=lambda j: j["id"]), "leads": [l for l in leads if DEV.search(l["t"])]}, ensure_ascii=False, separators=(",", ":")))
    (ROOT / "feeds" / "market_status.json").write_text(json.dumps(
        {"generated": NOW.isoformat(), "seconds": int(time.time() - T0), "boards": STATUS, "remote_boards": rem, "pages": results}, ensure_ascii=False, indent=0))
    ok = sum(1 for v in STATUS.values() if "error" not in v)
    log("read", ok, "failed", len(STATUS) - ok, "software offers", len(out))


if __name__ == "__main__":
    main()
