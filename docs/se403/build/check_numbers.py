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

# ---- allow-list: design / config constants (value -> source) ----------------
# Spec = docs/superpowers/specs/2026-12-09-se403-report-deck-rebuild-design.md
# Code = .superpowers/sdd/2026-12-10-se403-report-deck-rebuild/code-facts.md
DESIGN = {
    15: "offer 15 s (spec l.169/180, code)",
    2: "lease 2 s, map target 2,000 ms (spec l.180)",
    500: "reclaim sweep 500 ms (spec l.180)",
    120: "search timeout / dead-zone grace 120 s (global-constraints)",
    40: "radius step at 40 s (global-constraints)",
    80: "radius step at 80 s (global-constraints)",
    3007: "location-service port (spec l.166)",
    3008: "dispatch-service port (spec l.166)",
    3009: "realtime-gateway port (spec l.166)",
    3000: "gateway port; 3,000 drivers (spec l.126, 166)",
    8080: "web port (spec l.166)",
    80: "web port inside base compose (docker-compose.yml)",
    1000: "1,000 pings/s, 1,000 orders (spec l.126)",
    2000: "map p95 target 2,000 ms (spec l.126)",
    10: "match / reclaim target 10 s (spec l.127)",
    5: "replay <= 5 s, 5-minute runs (spec l.126, 129)",
    45: "dead zone 45 s (spec l.129)",
    30: "30 days retention / 30 min stale orders (spec; slides R2/R10)",
    60: "all orders settled within 60 s (global-constraints, E3)",
    800: "800 orders in 5 min (spec l.127)",
    100: "realtime batch 100 ms (slides l.198 / code)",
    95: "p95 percentile definition (slides.yaml l.93)",
    99.9: "E5 / QA-05 availability 99.9% (global-constraints)",
    1: "error budget < 1% (spec l.127)",
    3: "driver ping interval 3 s (spec l.126)",
    8: "8 km radius; destructive 8/8 (global-constraints)",
    409: "HTTP status in order API (code-facts)",
    401: "HTTP status (authz matrix, e2e README)",
    403: "HTTP status (authz matrix, e2e README)",
    404: "HTTP status (authz matrix, e2e README)",
    200: "HTTP status (authz matrix, e2e README)",
    # stack versions, from docker-compose.yml / apps/web/package.json
    19: "React 19 (apps/web/package.json)",
    20: "Node.js 20 (docker-compose.yml node:20-alpine)",
    15.0: "PostgreSQL 15 (docker-compose.yml postgres:15-alpine)",
    7: "Redis 7 (docker-compose.yml redis:7-alpine)",
    11: "11 evidence flows (e2e README)",
    13: "Playwright 13/13 (e2e README)",
    2023: "Decree 13/2023 (baseline/report.md, 00-kickoff.md)",
}
DESIGN_FRACTIONS = {"13/2023": "Decree 13/2023 (docs/se403/report/00-kickoff.md)"}
# -----------------------------------------------------------------------------

NUM = re.compile(r"(?<![\w.#/-])(\d+(?:,\d{3})*(?:\.\d+)?)(?:\s*(%|ms\b|s\b))?")
FRAC = re.compile(r"(?<![\w.])(\d+(?:,\d{3})*/\d+(?:,\d{3})*)(?![\w/])")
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
        yield raw + (" " + unit if unit else ""), num(raw), dec, False

def leaves(o):
    if isinstance(o, bool): return
    if isinstance(o, (int, float)): yield float(o)
    elif isinstance(o, dict):
        for v in o.values(): yield from leaves(v)
    elif isinstance(o, list):
        for v in o: yield from leaves(v)

def build_sources(results, env, docs):
    vals = set(float(k) for k in DESIGN)
    for v in leaves(results) if results else []:
        # ms<->s, ratio<->%, bytes<->MB/GB shown in tables
        vals.update([v, v / 1000, v * 100, v / 100, v / 1e6, v / 1e9, v / 2**20, v / 2**30])
    for v in leaves(env) if env else []:
        vals.update([v, v / 1e9, v / 2**30, v / 2**20])
    texts = set()
    for t in docs:
        texts.update(m.group(1).replace(",", "") for m in FRAC.finditer(t))
        for m in re.finditer(r"(?<![\w.])\d+(?:,\d{3})*(?:\.\d+)?", t):
            vals.add(num(m.group(0)))
    return vals, {t for d in docs for t in re.findall(r"\d+/\d+", d)}

def sourced(val, dec, vals):
    return any(round(s, dec) == round(val, dec) for s in vals if abs(s) < 1e15)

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
    vals, fracs = build_sources(results, env, docs)
    fracs |= set(DESIGN_FRACTIONS)

    bad = 0
    for f in (report, slides):
        if not f.exists():
            print(f"note: {f} missing, skipped"); continue
        for i, line in enumerate(f.read_text(encoding="utf-8").splitlines(), 1):
            if re.match(r"\s*(n|speaker|results|image):", line): continue
            for disp, v, dec, isfrac in candidates(line):
                ok = disp in fracs if isfrac else sourced(v, dec, vals)
                if not ok:
                    bad += 1; print(f"{f}:{i}: {disp}")
    print(f"{bad} unsourced number(s)")
    return 1 if bad else 0

if __name__ == "__main__":
    sys.exit(main())
