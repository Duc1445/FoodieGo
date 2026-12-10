"""Lint report Markdown: forbidden terms and missing required terms.
Usage: python lint_content.py [files...]   (default: every .md under ../report)
Exit 1 and print `file:line: term` on any problem.
"""
import glob
import re
import sys
from pathlib import Path

REPORT = Path(__file__).resolve().parent.parent / "report"
FORBIDDEN = re.compile(
    r"broker-geo-store|run-native|store-adapter|redis-resp|verify-qa|stand-in store"
    r"|in-memory store|dual-mode|51/51|600 simulated|prototype's own test client"
    r"|\b400[0-4]\b",
    re.I,
)
REQUIRED = {
    "01-drivers.md": [f"QA-{i:02d}" for i in range(1, 9)] + [f"BG-{i:02d}" for i in range(1, 6)],
    "02-design.md": ["location-service", "dispatch-service", "realtime-gateway", "driver-bot",
                     "3007", "3008", "3009", "fencing", "15 s", "500 ms"],
    "03-atam.md": [f"R{i}" for i in range(1, 11)],
    "04-prototype-evidence.md": ["E1", "E2", "E3", "E4", "E5", "125/125", "8/8", "13/13", "11/11"],
}


def has(text, term):
    # ids like R1 or E1 must not match R10 / E12 / "ER1"
    return re.search(rf"(?<![\w-]){re.escape(term)}(?![\w])", text) is not None


def main(args):
    bad, files = [], []
    for a in args:
        hit = sorted(glob.glob(a, recursive=True))
        files += hit
        if not hit:
            bad.append(f"{a}: not found")
    adr_dirs = set()
    for f in files:
        f = Path(f)
        text = f.read_text(encoding="utf-8")
        for n, line in enumerate(text.splitlines(), 1):
            for m in FORBIDDEN.finditer(line):
                bad.append(f"{f}:{n}: {m.group()}")
        for term in REQUIRED.get(f.name, []):
            if not has(text, term):
                bad.append(f"{f}:0: missing {term}")
        if f.parent.name == "adr":
            adr_dirs.add(f.parent)
    for d in sorted(adr_dirs):
        bad += [f"{d}:0: missing ADR-{i:03d}.md" for i in range(1, 10) if not (d / f"ADR-{i:03d}.md").exists()]
    if bad:
        print("\n".join(bad))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:] or [str(REPORT / "**" / "*.md")]))
