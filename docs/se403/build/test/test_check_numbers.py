import shutil, subprocess, sys, tempfile, unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
SCRIPT = ROOT / "docs/se403/build/check_numbers.py"
SAMPLE = ROOT / "tests/perf/test/fixtures/results.sample.json"
SLIDES = ROOT / "docs/se403/slides.yaml"


def run(slides):
    return subprocess.run([sys.executable, str(SCRIPT), "--results", str(SAMPLE), "--slides", str(slides),
                           "--report", str(slides.parent / "none.md")], capture_output=True, text=True)


def run_text(text):
    with tempfile.TemporaryDirectory() as d:
        s = Path(d) / "slides.yaml"
        s.write_text(text + "\n", encoding="utf-8")
        return run(s)


class T(unittest.TestCase):
    def test_invented_number_fails(self):
        with tempfile.TemporaryDirectory() as d:
            s = Path(d) / "slides.yaml"
            shutil.copy(SLIDES, s)
            with s.open("a", encoding="utf-8") as f:
                f.write('\nbody: "Latency was 12,345 ms"\n')
            r = run(s)
            self.assertEqual(r.returncode, 1, r.stdout)
            self.assertIn("12,345 ms", r.stdout)

    def test_sourced_number_passes(self):
        r = run_text('body: "offer 15 s, 3,000 drivers, 125/125, 172 per second"')
        self.assertEqual(r.returncode, 0, r.stdout)

    def test_measured_lines_strict(self):
        for t in ('body: "p95 10 s"', 'body: "median 47 s"', 'body: "measured 60 ms"',
                  'body: "p95 1.3 s"', 'body: "measured 17,200 pings"'):
            self.assertEqual(run_text(t).returncode, 1, t)

    def test_target_line_exempt(self):
        self.assertEqual(run_text('body: "target p95 ≤ 2,000 ms"').returncode, 0)

    def test_requirement_phrasing_exempt(self):
        self.assertEqual(run_text('body: "Matched within 10 s (p95)"').returncode, 0)
        self.assertEqual(run_text('body: "errors under 1%, map within 2 s (p95)"').returncode, 0)
        self.assertEqual(run_text('body: "measured p95 10 s"').returncode, 1)


if __name__ == "__main__":
    unittest.main()
