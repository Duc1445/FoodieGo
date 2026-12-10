"""Re-create the cropped slide screenshots from docs/e2e-evidence (originals stay untouched).
Run from the repo root: python docs/se403/figures/screens/crop_screens.py [name-prefix ...]
(with prefixes, only the matching crops are rewritten)
Boxes are (left, top, right, bottom) in pixels of the original screenshot; they are also listed in SOURCE.md."""
import sys
from pathlib import Path
from PIL import Image

EVIDENCE = Path("docs/e2e-evidence/2026-12-09")
OUT = Path(__file__).parent
CROPS = {
    "01-food-cash-order-03-checkout-cash": (250, 600, 800, 770),
    "01-food-cash-order-06-merchant-merchant-accepted": (300, 80, 1320, 340),
    "01-food-cash-order-08-driver-offer-modal-countdown": (400, 255, 960, 545),
    "01-food-cash-order-11-live-map-driver-moving": (180, 200, 1200, 700),
    "02-ride-booking-05-driver-offer-modal-countdown": (400, 255, 960, 545),
    "03-offer-decline-expire-04-offer-1-moved-to-driver2": (260, 40, 1366, 500),
    "04-admin-live-map-bots-04-bots-on-the-map-t0": (270, 85, 1000, 420),
    "05-surge-peak-03-customer-quote-with-surge-badge": (316, 688, 1052, 812),
    "06-hue-city-02-city-switched-to-hue": (270, 80, 1000, 400),
    "07-dead-zone-03-during-dead-zone-grey-markers": (280, 159, 1342, 610),
    "08-dispatcher-failover-06-grafana-grafana-dispatcher-health-panel": (336, 112, 1068, 612),
    "09-stuck-order-resolve-01-stuck-panel-two-orders": (270, 560, 900, 800),
    "10-authz-01-authz-matrix": (20, 25, 900, 310),
    "11-grafana-dashboard-02-gofood-live-with-header": (330, 100, 1520, 720),
}
dirs = sorted(d.name for d in EVIDENCE.iterdir() if d.is_dir() and d.name[:2].isdigit())
only = sys.argv[1:]
for name, box in CROPS.items():
    if only and not name.startswith(tuple(only)):
        continue
    d = next(d for d in dirs if name.startswith(d + "-"))
    im = Image.open(EVIDENCE / d / (name[len(d) + 1:] + ".png"))
    im.crop(box).save(OUT / (name + ".png"))
    print(name, box)
