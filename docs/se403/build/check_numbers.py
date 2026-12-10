#!/usr/bin/env python3
"""Guard: every number in the measured-results report section and the slide
script must trace to a source. Prints `file:line: value` per unsourced number,
exits 1 if any, else 0.

Usage: check_numbers.py [--results PATH] [--slides PATH] [--report PATH]
Sources: results.json (every numeric leaf, rounded to the displayed precision,
with ms<->s and ratio<->% conversions), env.json beside it, the two status docs,
and DESIGN below.
"""
import argparse, json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]

# ---- allow-list: design / config constants ((value, unit) -> source) ---------
# unit None = any (or no) unit; "s"/"ms"/"%" = only with that unit.
# Spec = docs/superpowers/specs/2026-12-09-se403-report-deck-rebuild-design.md
# Not used on "measured" lines (see MEASURED): those need results.json/env.json.
DESIGN = {
    (15, "s"): "offer 15 s (spec l.169/180)",
    (2, "s"): "lease 2 s (spec l.180)",
    (500, "ms"): "reclaim sweep 500 ms (spec l.180)",
    (120, "s"): "search timeout / dead-zone grace 120 s (global-constraints)",
    (40, "s"): "radius step at 40 s (global-constraints)",
    (80, "s"): "radius step at 80 s (global-constraints)",
    (3007, None): "location-service port (spec l.166)",
    (3008, None): "dispatch-service port (spec l.166)",
    (3009, None): "realtime-gateway port (spec l.166)",
    (3000, None): "gateway port; 3,000 drivers (spec l.126, 166)",
    (8080, None): "web port (spec l.166)",
    (80, None): "web port inside base compose; 80 s radius step (docker-compose.yml)",
    (1000, None): "1,000 pings/s, 1,000 orders (spec l.126)",
    (2000, "ms"): "map p95 target 2,000 ms (spec l.126)",
    (10, "s"): "match / reclaim target 10 s (spec l.127)",
    (5, "s"): "replay target 5 s (spec l.129)",
    (3, "s"): "driver ping interval 3 s (spec l.126)",
    (45, "s"): "dead zone 45 s (spec l.129)",
    (30, None): "30 days retention / 30 min stale orders (slides R2/R10)",
    (60, "s"): "all orders settled within 60 s (global-constraints, E3)",
    (800, None): "800 orders in 5 min (spec l.127)",
    (100, "ms"): "realtime batch 100 ms (slides l.198)",
    (100, None): "'95 out of 100' p95 definition (slides.yaml l.93)",
    (95, None): "p95 percentile definition (slides.yaml l.93)",
    (99.9, "%"): "E5 / QA-05 availability 99.9% (global-constraints)",
    (1, "%"): "error budget < 1% (spec l.127)",
    (409, None): "HTTP status in order API (code-facts)",
    (401, None): "HTTP status (authz matrix, e2e README)",
    (403, None): "HTTP status (authz matrix, e2e README)",
    (404, None): "HTTP status (authz matrix, e2e README)",
    (200, None): "HTTP status (authz matrix, e2e README)",
    (19, None): "React 19 (apps/web/package.json l.25)",
    (20, None): "Node.js 20 (docker-compose.yml node:20-alpine)",
    (15, None): "PostgreSQL 15 (docker-compose.yml postgres:15-alpine)",
    (7, None): "Redis 7 (docker-compose.yml redis:7-alpine)",
    (11, None): "11 evidence flows (e2e README)",
    (13, None): "Playwright 13/13 (e2e README)",
}
DESIGN_FRACTIONS = {"13/2023": "Decree 13/2023/ND-CP (docs/se403/report/00-kickoff.md:52)"}
# Lines containing one of these words show measured values; a number with a unit
# (or a large bare count) there must come from results.json / env.json only.
MEASURED = re.compile(r"\b(p50|p95|p99|median|mean|max|measured)\b", re.I)
EXEMPT = re.compile(r"target|≤|<=", re.I)  # target lines state goals, not results
# requirement phrasing right before a number (within ~3 words) marks it a goal
REQ = re.compile(r"(within|under|at most|at least|below|≤|<=|target)", re.I)
def is_requirement(line, disp):
    m = re.search(r"(?<![\d.,])" + re.escape(re.split(r"[ %]", disp)[0]) + r"(?![\d])", line)
    return bool(m) and bool(REQ.search(" ".join(line[:m.start()].split()[-3:])))
# -----------------------------------------------------------------------------

NUM = re.compile(r"(?<![\w.#/-])(\d+(?:,\d{3})*(?:\.\d+)?)(?:\s*(%|ms\b|s\b))?")
FRAC = re.compile(r"(?<![\w.])(\d+(?:,\d{3})*/\d+(?:,\d{3})*)(?!\w|/(?!ND-CP))")
STRIP = [
    re.compile(r"https?://\S+"),
    re.compile(r"\d{4}-\d{2}-\d{2}"),                 # dates
    re.compile(r"\b(?:QA|BG|ADR|UC|NFR|FR)-\d+\b"),   # ids
    re.compile(r"\b[RE]\d{1,2}\b(?:\s*\.\.\s*[RE]?\d{1,2})?"),  # R1..R10, E1..E5
    re.compile(r"#[0-9a-fA-F]{3,8}\b"),               # hex colours
    re.compile(r"\b[0-9a-f]{7,40}\b"),                # commit hashes
    re.compile(r"\bv?\d+\.\d+\.\d+\S*"),              # versions
    re.compile(r"[\w.-]*[A-Za-z][\w.-]*/[\w./-]+"),   # file paths
    re.compile(r"[\w.-]+\.(?:png|md|json|mjs|py|yaml|yml|ts|js|docx|pptx)\b"),
    re.compile(r"\b20(?:2[4-7])\b"),                  # years
]

def num(s): return float(s.replace(",", ""))

def candidates(line):
    """yield (display, value, decimals|None, is_fraction) for checkable numbers"""
    for p in STRIP:
        line = p.sub(" ", line)
    for m in FRAC.finditer(line):
        yield m.group(1), None, None, True
    line = FRAC.sub(" ", line)
    for m in NUM.finditer(line):
        raw, unit = m.group(1), m.group(2)
        digits = len(re.sub(r"\D", "", raw.split(".")[0]))
        if digits < 2 and not unit:
            continue
        dec = len(raw.split(".")[1]) if "." in raw else 0
        yield raw + ((unit if unit == "%" else " " + unit) if unit else ""), num(raw), dec, False

def leaves(o, key=""):
    if isinstance(o, bool): return
    if isinstance(o, (int, float)): yield key, float(o)
    elif isinstance(o, dict):
        for k, v in o.items():
            if k.lower() not in ("target", "targets"):  # goals are not measurements
                yield from leaves(v, k)
    elif isinstance(o, list):
        for v in o: yield from leaves(v, key)

def measured_values(results, env):
    """results.json + env.json leaves -> {unit: values}; unit None = any/bare.
    Conversions: ms<->s by key suffix (Ms / S), ratio -> % for 0..1 leaves,
    bytes -> MB/GB only for env memory keys."""
    by = {None: set(), "ms": set(), "s": set(), "%": set()}
    for k, v in leaves(results) if results else []:
        by[None].add(v)
        kl = k.lower()
        if k.endswith("Ms"): by["ms"].add(v); by["s"].add(v / 1000)
        elif k.endswith("S") and "pers" not in kl: by["s"].add(v); by["ms"].add(v * 1000)
        elif "pct" in kl or "percent" in kl: by["%"].add(v)
        elif k == "t": by["s"].add(v)
        elif 0 <= v <= 1: by["%"].add(v * 100)
    for k, v in leaves(env) if env else []:
        by[None].add(v)
        if "bytes" in k.lower():
            by[None].update([v / 1e6, v / 1e9, v / 2**20, v / 2**30])
    return by

def doc_values(docs):
    vals = set()
    for t in docs:
        for m in re.finditer(r"(?<![\w.])\d+(?:,\d{3})*(?:\.\d+)?", t):
            vals.add(num(m.group(0)))
    return vals, {m for t in docs for m in re.findall(r"\d+/\d+", t)}

def near(val, dec, vals):
    return any(round(s, dec) == round(val, dec) for s in vals if abs(s) < 1e15)

def design_ok(val, unit):
    return any(v == val and u in (None, unit) for v, u in DESIGN)

def latest_results():
    ds = sorted(p for p in (ROOT / "tests/perf/results").glob("*/results.json"))
    return ds[-1] if ds else None

def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--results"); ap.add_argument("--slides"); ap.add_argument("--report")
    a = ap.parse_args(argv)
    slides = Path(a.slides) if a.slides else ROOT / "docs/se403/slides.yaml"
    report = Path(a.report) if a.report else ROOT / "docs/se403/report/04-prototype-evidence.md"
    rpath = Path(a.results) if a.results else latest_results()
    results = env = None
    if rpath and rpath.exists():
        results = json.loads(rpath.read_text(encoding="utf-8"))
        ep = rpath.parent / "env.json"
        if ep.exists(): env = json.loads(ep.read_text(encoding="utf-8"))
        else: print(f"note: {ep} missing, env.json source skipped")
    else:
        print("note: no results.json found, results source skipped")
    docs = [p.read_text(encoding="utf-8") for p in
            (ROOT / "docs/v2-integration-status.md", ROOT / "docs/e2e-evidence/2026-12-09/README.md") if p.exists()]
    strict = measured_values(results, env)
    dvals, fracs = doc_values(docs)
    fracs |= set(DESIGN_FRACTIONS)

    bad = 0
    for f in (report, slides):
        if not f.exists():
            print(f"note: {f} missing, skipped"); continue
        for i, line in enumerate(f.read_text(encoding="utf-8").splitlines(), 1):
            if re.match(r"\s*(n|speaker|results|image):", line): continue
            for disp, v, dec, isfrac in candidates(line):
                if isfrac:
                    ok = disp in fracs
                else:
                    unit = "%" if disp.endswith("%") else (disp.split()[1] if " " in disp else None)
                    if MEASURED.search(line) and not EXEMPT.search(line) and not is_requirement(line, disp) and (unit or (v >= 1000 and not design_ok(v, unit))):
                        ok = near(v, dec, strict[unit])
                    else:
                        ok = design_ok(v, unit) or near(v, dec, set().union(*strict.values()) | dvals)
                if not ok:
                    bad += 1; print(f"{f}:{i}: {disp}")
    print(f"{bad} unsourced number(s)")
    return 1 if bad else 0

if __name__ == "__main__":
    sys.exit(main())
