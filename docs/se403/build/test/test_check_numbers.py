import shutil, subprocess, sys, tempfile, unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
SCRIPT = ROOT / "docs/se403/build/check_numbers.py"
SAMPLE = ROOT / "tests/perf/test/fixtures/results.sample.json"
SLIDES = ROOT / "docs/se403/slides.yaml"

def run(slides):
    return subprocess.run([sys.executable, str(SCRIPT), "--results", str(SAMPLE), "--slides", str(slides),
                           "--report", str(slides.parent / "none.md")], capture_output=True, text=True)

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
        with tempfile.TemporaryDirectory() as d:
            s = Path(d) / "slides.yaml"
            s.write_text('body: "offer 15 s, 3,000 drivers, 125/125, 172 per second"\n', encoding="utf-8")
            self.assertEqual(run(s).returncode, 0)

if __name__ == "__main__":
    unittest.main()
