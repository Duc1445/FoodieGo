# Soạn lại báo cáo và slide SE403 trên FoodieGo đã gộp: kế hoạch thực hiện

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Đo lại E1 đến E5 trên stack Docker của FoodieGo ở quy mô 3.000 tài xế. Viết lại nội dung báo cáo và slide quanh một hệ thống duy nhất. Sinh ra hai file `FoodieGo_SE403_Architecture_Report.docx` và `FoodieGo_SE403_Presentation.pptx` bằng code.

**Architecture:**
- **Đo:** máy đo chạy trên host (Node 24), tái dùng `tests/e2e/helpers/*`. Tải tài xế chạy bằng 10 container dùng image `driver-bot`. Mỗi container giữ một lát tài khoản `perf-dn-*`, nên mỗi container có IP riêng. Số bot điều khiển qua kênh Redis `ctlBots` có sẵn (`set-count`, `peak`, `peak-end`).
- **Nguồn nội dung:** báo cáo viết bằng Markdown trong `docs/se403/report/`, slide viết bằng YAML trong `docs/se403/slides.yaml`.
- **Sinh file:**
  - báo cáo: `build_report.py`, chép từ `gofood-se403-v2fix/scripts/build_docx.py`, dùng python-docx;
  - slide: `build_deck.mjs`, dùng pptxgenjs;
  - hình: `render_figures.py`, chép từ `render_diagrams.py`, dùng Pillow.

**Tech Stack:** Node 24 (`node --test`), `redis` ^6 và `pg` ^8 (đã có ở root), `ws` (lấy từ `apps/web`), Python 3.14 với python-docx, python-pptx, Pillow, defusedxml, lxml, pptxgenjs, js-yaml, Word và PowerPoint qua COM (PowerShell).

**Spec:** `docs/superpowers/specs/2026-12-09-se403-report-deck-rebuild-design.md`

## Global Constraints

- Báo cáo và slide viết tiếng Anh đơn giản. Ghi chú người nói cũng tiếng Anh, có tên người nói (Chinh slide 1–9, Đức 10–19, Huy 20–23, cả nhóm 24).
- File đầu ra ghi vào `D:\Document\Lab1\` với đúng hai tên `FoodieGo_SE403_Architecture_Report.docx` và `FoodieGo_SE403_Presentation.pptx`. Không ghi đè hay xóa file nào khác ở đó.
- Tham số hệ thống viết đúng như mã: lời mời 15 s, hạn thuê 2 s, quét hạn thuê 500 ms, bán kính 2/5/8 km lúc 0/40/80 s, hết hạn tìm 120 s, mất sóng giữ 120 s, cổng location 3007, dispatch 3008 (hai bản), realtime 3009, gateway 3000, web 8080.
- Không sửa mã trong `apps/` và `packages/`. Được đổi biến môi trường trong compose và tài nguyên Docker Desktop, mỗi lần đổi ghi vào `meta.configChanges` của JSON. Mỗi thí nghiệm chạy tối đa 3 lần, mọi lần chạy đều lưu.
- Mục tiêu đo: E1 ≥ 1.000 ping/giây được nhận và bản đồ ≤ 2.000 ms (p95). E2 ghép tài xế ≤ 10 s (p95, tới ASSIGNED) và lỗi < 1%. E3 không giao trùng, reclaim ≤ 10 s, mọi đơn ổn định trong 60 s. E4 không hủy chuyến, gửi bù ≤ 5 s, Huế chạy mà không sửa mã, 0 rò rỉ. E5 ≥ 99,9% đơn thành công.
- Trọng số đóng góp, peer review và checklist nộp bài chép nguyên từ báo cáo cũ. Nhật ký AI thêm các mục của đợt gộp.
- Commit trên `feat/v2-update`, `git add` từng file, không dùng `-A`. Subject viết thường (commitlint). Không có dòng `Co-Authored-By`, không nhắc tới AI.
- Thư mục `tests/perf/out/`, `docs/se403/build/node_modules/` và `docs/se403/build/__pycache__/` phải được gitignore.

## Review Focus

1. **Mã 429 của giới hạn tần suất lẫn vào kết quả.** Gateway đếm theo IP (5.000/15 phút) và mọi lời gọi từ host đi chung một IP NAT. Máy đo phải đếm 429 riêng, khởi động lại `gateway` trước E2, E3, E5, và ghi việc đó vào `meta.configChanges`. Test nằm ở Task 2 (`summarizeStatuses` tách 429).
2. **Lệch đồng hồ giữa host và VM của Docker.** Độ trễ chỉ đo trong cùng một tiến trình: thời điểm gửi và thời điểm nhận đều ở máy đo trên host. Không bao giờ trừ timestamp của container cho timestamp của host. Test ở Task 3 (`matchProbeLatency` chỉ dùng thời gian do máy đo ghi).
3. **Trạng thái dơ giữa các thí nghiệm**: tài xế còn BUSY, đơn cũ còn SEARCHING, `config/cities.json` bị ghi. Mỗi thí nghiệm bắt đầu bằng `assertCleanStart()`; trước E2, E3, E5 chạy `pnpm demo:reset`, sau E4 chạy `git checkout config/cities.json`. Test ở Task 3.
4. **Chữ tiếng Anh dài tràn khung slide.** Ảnh PNG xuất qua PowerPoint được một subagent soát. Ngoài ra `build_deck.mjs` từ chối nội dung vượt giới hạn ký tự của từng layout. Test ở Task 15.
5. **Số trong văn xuôi lệch với JSON sau khi chạy lại.** `check_numbers.py` so mọi số trong `04-prototype-evidence.md` và `slides.yaml` với `results.json`, `v2-integration-status.md` và `e2e-evidence/2026-12-09/README.md`. Test ở Task 16.

---

## File Structure

```
tests/perf/
  README.md                  cách chạy, thứ tự, dọn dẹp
  docker-compose.perf.yml    10 service load-01..load-10 (image driver-bot)
  seed-drivers.mjs           tạo perf-dn-0001..3000 + ghi lát tài khoản vào out/
  run.mjs                    CLI: node tests/perf/run.mjs E1 [E2 ...]
  lib/stats.mjs              percentiles, summarizeStatuses
  lib/plan.mjs               planSlices, stepPerContainer
  lib/collect.mjs            dockerStats, promQuery, cityWatch, matchProbeLatency
  lib/fleet.mjs              setFleet, waitOnline, assertCleanStart, restartGateway
  experiments/e1-gps.mjs  e2-rush.mjs  e3-race.mjs  e4-deadzone-hue.mjs  e5-chat.mjs
  test/*.test.mjs            unit test cho lib/
  test/fixtures/results.sample.json
  results/2026-12-10/results.json, runs/*.json, env.json
docs/se403/
  baseline/report.md, baseline/slides.md     văn bản trích từ hai file cũ (tham khảo)
  report/00-kickoff.md 01-drivers.md 02-design.md 03-atam.md 04-prototype-evidence.md
         05-lessons-defense.md 06-presentation-plan.md ai-log.md adr/ADR-001..009.md adr/mapping.md
  slides.yaml                                 kịch bản slide (YAML nhiều document)
  figures/*.png, figures/screens/*.png
  build/requirements.txt package.json .gitignore
  build/extract_baseline.py render_figures.py build_report.py build_deck.mjs
  build/lint_content.py check_numbers.py office.ps1
```

`slides.yaml` thay cho `slides.md` của spec: cùng vai trò, nhưng là YAML để `build_deck.mjs` đọc thẳng.

---

### Task 1: Công cụ dựng file và trích văn bản gốc

**Files:**
- Create: `docs/se403/build/requirements.txt`, `docs/se403/build/package.json`, `docs/se403/build/.gitignore`
- Create: `docs/se403/build/extract_baseline.py`
- Create: `docs/se403/baseline/report.md`, `docs/se403/baseline/slides.md` (file sinh ra, có commit)

**Interfaces:**
- Produces: `python docs/se403/build/extract_baseline.py <docx> <pptx> <outdir>` ghi ra hai file Markdown.
  - Báo cáo: heading theo style (`Heading1` thành `#`), bảng thành bảng Markdown.
  - Slide: mỗi slide là một khối `<!-- Slide N -->`, gồm chữ trên slide và mục `Notes:`.

- [ ] **Step 1:** Viết các file cài đặt.
  - `requirements.txt` gồm: `python-docx`, `python-pptx`, `Pillow`, `defusedxml`, `lxml`.
  - `package.json`: `{"name":"se403-build","private":true,"type":"module","dependencies":{"pptxgenjs":"^3.12.0","js-yaml":"^4.1.0"}}`. Thư mục này nằm ngoài `pnpm-workspace.yaml` nên cài bằng `npm install`.
  - `.gitignore`: `node_modules/`, `__pycache__/`.
- [ ] **Step 2:** Cài: `pip install --user -r docs/se403/build/requirements.txt` và `npm install --prefix docs/se403/build`. Kết quả mong đợi: `python -c "import docx, pptx, PIL"` không báo lỗi, `node -e "require('./docs/se403/build/node_modules/pptxgenjs')"` không báo lỗi.
- [ ] **Step 3:** Viết `extract_baseline.py`: duyệt `document.element.body` theo thứ tự (đoạn văn và bảng), rồi đọc slide, ghi chú và chữ trong group shape bằng python-pptx.
- [ ] **Step 4:** Chạy với `D:\Document\Lab1\FoodieGo_to_GoFood_SE403_Supplementary_Report.docx` và `D:\Document\Lab1\FoodieGo_GoFood_Combined_Presentation_VI.pptx`. Kiểm:
  - `report.md` có 21 dòng `# ` (Heading1) và 57 bảng;
  - `slides.md` có 32 khối `<!-- Slide`;
  - hai file nguồn có SHA256 không đổi trước và sau khi chạy.
- [ ] **Step 5:** Commit `docs/se403/build/{requirements.txt,package.json,.gitignore,extract_baseline.py}` và `docs/se403/baseline/*`, message: `docs(se403): build tooling and baseline text of the old report and deck`.

---

### Task 2: Khung máy đo: thống kê, chia lát, seed 3.000 tài xế, compose tải

**Files:**
- Create: `tests/perf/lib/stats.mjs`, `tests/perf/lib/plan.mjs`, `tests/perf/seed-drivers.mjs`, `tests/perf/docker-compose.perf.yml`, `tests/perf/.gitignore` (`out/`)
- Test: `tests/perf/test/stats.test.mjs`, `tests/perf/test/plan.test.mjs`

**Interfaces:**
- Produces:
  - `percentiles(values: number[]) -> {n, p50, p95, p99, max}`: nearest-rank; mảng rỗng trả `{n:0, p50:null, p95:null, p99:null, max:null}`.
  - `summarizeStatuses(codes: number[]) -> {ok2xx, r429, r4xx, r5xx, other, total}`: trong đó `r4xx` không tính 429.
  - `planSlices({count, containers, probes}) -> {slices: string[][], probes: string[]}`: email dạng `perf-dn-0001@sim.foodiego.vn`. Probe lấy `probes` email cuối, phần còn lại chia đều cho các container.
  - `stepPerContainer(totalDrivers, {containers, probes}) -> number` = `(totalDrivers - probes) / containers`; ném lỗi nếu không chia hết.
  - `node tests/perf/seed-drivers.mjs --count 3000 --containers 10 --probes 20` ghi ra `tests/perf/out/drivers-01.json` … `drivers-10.json` (`{"drivers":[{"email","cityId":"danang"}],"customers":[]}`) và `tests/perf/out/probes.json` (`["perf-dn-2981@…", …]`).

- [ ] **Step 1: Viết test lỗi**

```js
test('percentiles nearest-rank', () => {
  const v = Array.from({ length: 100 }, (_, i) => i + 1);
  assert.deepEqual(percentiles(v), { n: 100, p50: 50, p95: 95, p99: 99, max: 100 });
  assert.deepEqual(percentiles([]), { n: 0, p50: null, p95: null, p99: null, max: null });
});
test('summarizeStatuses keeps 429 apart', () => {
  assert.deepEqual(summarizeStatuses([202, 202, 429, 403, 503, 0]),
    { ok2xx: 2, r429: 1, r4xx: 1, r5xx: 1, other: 1, total: 6 });
});
test('planSlices 3000/10/20', () => {
  const { slices, probes } = planSlices({ count: 3000, containers: 10, probes: 20 });
  assert.equal(slices.length, 10); assert.ok(slices.every((s) => s.length === 298));
  assert.equal(probes.length, 20); assert.equal(slices[0][0], 'perf-dn-0001@sim.foodiego.vn');
  assert.equal(new Set([...slices.flat(), ...probes]).size, 3000);
});
test('stepPerContainer', () => {
  assert.deepEqual([500, 1000, 2000, 3000].map((n) => stepPerContainer(n, { containers: 10, probes: 20 })), [48, 98, 198, 298]);
  assert.throws(() => stepPerContainer(505, { containers: 10, probes: 20 }));
});
```

- [ ] **Step 2:** `node --test tests/perf/test/stats.test.mjs tests/perf/test/plan.test.mjs` phải FAIL (chưa có module).
- [ ] **Step 3:** Viết `stats.mjs` và `plan.mjs`.
- [ ] **Step 4:** Chạy lại lệnh ở Step 2, phải PASS.
- [ ] **Step 5:** Viết `seed-drivers.mjs` (dùng `pg` ở root, `DATABASE_URL` mặc định `postgres://postgres:postgres@localhost:5432/foodiego`; lấy chuỗi đúng từ `docker-compose.yml`).
  - Lấy `password` của `bot-dn-001@sim.foodiego.vn` làm hash chung.
  - INSERT theo đúng cột của `scripts/demo/seeders/user.seeder.js`: `id gen_random_uuid()`, `full_name 'Perf Driver NNNN'`, `role 'driver'`, `approval_status 'APPROVED'`, `vehicle_type 'motorbike'`, `vehicle_plate 'PERF-NNNN'`, `is_simulated true`, kèm `ON CONFLICT (email) DO NOTHING`.
  - Xóa các tài khoản này bằng `pnpm demo:reset`. Ghi rõ điều đó trong README.
- [ ] **Step 6:** Viết `docker-compose.perf.yml`.
  - Một anchor `x-load` chép `build`, `environment`, `volumes` và `networks` của service `driver-bot` trong `docker-compose.yml`, nhưng không chép `container_name`.
  - `BOTS_DANANG: 0`, `BOTS_HUE: 0`, mount thêm `./tests/perf/out:/perf:ro`.
  - Mười service `load-01..load-10`, mỗi service có `SIM_ACCOUNTS_FILE: /perf/drivers-NN.json`.
  - Kiểm bằng `docker compose -f docker-compose.yml -f tests/perf/docker-compose.perf.yml config --services`, phải liệt kê đủ `load-01..load-10`.
- [ ] **Step 7:** Commit các file của task, message: `test(perf): stats, account slices, 3000-driver seed and load compose`.

---

### Task 3: Bộ thu số đo và E1 (luồng GPS theo bậc)

**Files:**
- Create: `tests/perf/lib/collect.mjs`, `tests/perf/lib/fleet.mjs`, `tests/perf/experiments/e1-gps.mjs`, `tests/perf/run.mjs`, `tests/perf/README.md`
- Test: `tests/perf/test/collect.test.mjs`

**Interfaces:**
- Consumes: Task 2 (`percentiles`, `summarizeStatuses`, `stepPerContainer`); `tests/e2e/helpers/live.mjs` (`adminToken`, `snapshot`, `ping`, `driverOnlineAt`, `wsUrl`, `metricSum`, `dispatchMetrics`); `tests/e2e/helpers/auth.mjs` (`loginAccount`).
- Produces:
  - `parseDockerStatsLine(line: string) -> {name, cpuPct: number, memMb: number}`: đọc đầu ra `docker stats --no-stream --format "{{json .}}"`. Trường `MemUsage` có dạng `"512.3MiB / 7.6GiB"` hoặc `"1.2GiB / …"`.
  - `dockerStats(intervalMs=5000) -> {stop(): Promise<{name, cpuPctAvg, cpuPctMax, memMbMax}[]>}`.
  - `promQuery(expr: string) -> Promise<Array<{metric, value:number}>>` gọi `http://localhost:9090/api/v1/query`.
  - `cityWatch(adminTok, city) -> {on(type, fn(item, recvMs)), stop()}`: mở WebSocket admin như trang Bản đồ trực tiếp (đọc `apps/web` để biết tham số kênh thành phố), rồi tách khung `{type:'batch', items}`.
  - `matchProbeLatency(sent: Map<key, sentMs>, item, recvMs) -> number|null` với `key = driverId + ':' + lat.toFixed(7)`.
  - `setFleet(perContainer)` publish `{"cmd":"set-count","city":"danang","count":perContainer}` lên `channels.ctlBots` (lấy tên kênh từ `packages/realtime`), dùng client `redis` tới `redis://:redis123@localhost:6379`.
  - `waitOnline(adminTok, n, timeoutMs)`.
  - `dirtyReasons({activeOrders: Array<{id, status}>, gitStatusLines: string[]}) -> string[]`: hàm thuần. Trả lý do khi còn đơn SEARCHING_DRIVER, ASSIGNED hoặc PICKED_UP, hoặc khi có dòng git status chứa `config/cities.json`.
  - `assertCleanStart(adminTok)`: lấy đơn qua `listAdminOrders` và `git status --porcelain`, gọi `dirtyReasons`, ném lỗi nếu danh sách khác rỗng.
  - `restartGateway()` (`docker compose restart gateway`, chờ `/health`).
  - `run.mjs`:
    - Ghi `results/<YYYY-MM-DD>/runs/<ISO>-<exp>.json`. Mỗi file có `outcome` thuộc `completed`, `script-error` hoặc `aborted`.
    - Gộp lần `completed` mới nhất của mỗi thí nghiệm vào `results/<date>/results.json`.
    - `meta` gồm: `{date, commit, machine:{cpu, threads, ramGb, os, dockerVersion, node}, configChanges:[{key, from, to, reason}], runs:[{file, experiment, outcome}]}`.
  - Schema E1 dùng chung cho các task sau:

```json
"E1": { "target": {"acceptedPerS": 1000, "mapP95Ms": 2000},
  "steps": [{ "drivers": 500, "durationS": 120, "acceptedPerS": 0, "statuses": {"ok2xx":0,"r429":0,"r4xx":0,"r5xx":0,"other":0,"total":0},
              "pingRttMs": {"n":0,"p50":0,"p95":0,"p99":0,"max":0}, "mapLatencyMs": {"n":0,"p50":0,"p95":0,"p99":0,"max":0} }],
  "timeline": [{ "t": 0, "acceptedPerS": 0 }], "cpuByContainer": [{ "name": "", "cpuPctAvg": 0, "cpuPctMax": 0, "memMbMax": 0 }],
  "maxSustainedDrivers": 3000, "met": true }
```

- [ ] **Step 1: Viết test lỗi** cho `parseDockerStatsLine` và `matchProbeLatency`.

```js
test('docker stats line', () => {
  const l = '{"Name":"foodiego-location-service","CPUPerc":"37.5%","MemUsage":"1.2GiB / 7.6GiB"}';
  assert.deepEqual(parseDockerStatsLine(l), { name: 'foodiego-location-service', cpuPct: 37.5, memMb: 1228.8 });
});
test('probe latency uses only runner clocks', () => {
  const sent = new Map([['d1:16.0544001', 1000]]);
  assert.equal(matchProbeLatency(sent, { driverId: 'd1', lat: 16.0544001 }, 1180), 180);
  assert.equal(matchProbeLatency(sent, { driverId: 'd2', lat: 16.0544001 }, 1180), null);
});
test('dirty start is reported', () => {
  assert.deepEqual(dirtyReasons({ activeOrders: [], gitStatusLines: [] }), []);
  assert.equal(dirtyReasons({ activeOrders: [{ id: 'o1', status: 'ASSIGNED' }, { id: 'o2', status: 'DELIVERED' }],
    gitStatusLines: [' M config/cities.json'] }).length, 2);
});
```

- [ ] **Step 2:** `node --test tests/perf/test/collect.test.mjs` phải FAIL.
- [ ] **Step 3:** Viết `collect.mjs` và `fleet.mjs` theo Interfaces.
- [ ] **Step 4:** Chạy lại lệnh ở Step 2, phải PASS.
- [ ] **Step 5:** Viết `e1-gps.mjs` với `run(ctx) -> E1`.
  - Bậc `[500, 1000, 2000, 3000]`. Bậc đầu chạy 120 s, bậc cuối 300 s.
  - Mỗi bậc:
    - gọi `setFleet(stepPerContainer(n))` rồi `waitOnline`;
    - 20 probe (đọc `out/probes.json`) đứng ở các nút đường khác nhau gần `DANANG.a`, ping 3 s một lần với `lat` cộng thêm `seq * 1e-7` để mỗi ping có khóa duy nhất;
    - lấy `acceptedPerS` từ Prometheus: rate 30 s của `http_server_requests_total{job="gateway"}` ở route ping, status 2xx (xem `ALLOWED_HTTP_LABELS` trong `packages/metrics` để biết tên nhãn);
    - lấy `statuses` từ cùng counter, nhóm theo status;
    - `pingRttMs` và `mapLatencyMs` đo ở probe;
    - chạy `dockerStats` suốt bậc.
  - `maxSustainedDrivers` là bậc lớn nhất đạt cả hai mục tiêu.
- [ ] **Step 6:** Viết README: thứ tự `up` stack → `demo:reset` → seed → `up load-01..10` → `run.mjs`, cách dọn, và lý do khởi động lại gateway.
- [ ] **Step 7:** Thử khô không cần Docker: `node tests/perf/run.mjs --dry E1` phải in kế hoạch các bậc (500/1000/2000/3000 và 48/98/198/298 mỗi container) rồi thoát 0.
- [ ] **Step 8:** Commit, message: `test(perf): collectors, fleet control and the e1 gps ramp`.

---

### Task 4: E2 (cao điểm trưa, tăng giá, phân quyền) và E3 (tranh chấp, sập dispatch)

**Files:**
- Create: `tests/perf/experiments/e2-rush.mjs`, `tests/perf/experiments/e3-race.mjs`
- Test: `tests/perf/test/e2e3-pure.test.mjs`

**Interfaces:**
- Consumes: Task 3 (`cityWatch`, `setFleet`, `waitOnline`, `assertCleanStart`, `restartGateway`, `promQuery`); `pickRidePoints` từ `apps/driver-bot/src/customer-burst.js`; `loadRoadGraph` từ `packages/geo`; helper trong `live.mjs` (`quoteRide`, `snapshot`, `demoAction`, `dispatchMetrics`, `metricSum`, `listAdminOrders`, `orderDriverId`, `ACTIVE_STATUSES`).
- Produces:
  - `offerSentAt(expiresAtMs, offerTimeoutSec=15) -> number` = `expiresAtMs - offerTimeoutSec*1000`.
  - `maxDriversWithTwoActive(samples: Array<Array<{id, driverId, status}>>) -> number`.
  - Schema:

```json
"E2": { "target": {"assignedP95Ms": 10000, "errorRate": 0.01}, "orders": 800, "durationS": 300, "createErrors": {"ok2xx":0,"r429":0,"r4xx":0,"r5xx":0,"other":0,"total":0},
  "failed": 0, "unmatched": 0, "errorRate": 0, "firstOfferMs": {"n":0,"p50":0,"p95":0,"p99":0,"max":0}, "assignedMs": {"n":0,"p50":0,"p95":0,"p99":0,"max":0},
  "surgeTimeline": [{"t":0,"multiplier":1}], "constrained": {"offlineFraction": 0.8, "orders": 300, "surgeMax": 1, "surgeTimeline": [], "assignedMs": {}},
  "roleGuard": {"attempts": 300, "refused": 0}, "met": true },
"E3": { "target": {"reclaimMs": 10000, "settleS": 60}, "orders": 150, "killAtMs": 0, "reclaimMs": 0, "settledWithinS": 0,
  "doubleAssignedOrders": 0, "maxDriversWithTwoActive": 0, "finalStates": {}, "timeline": [{"t":0,"event":""}], "met": true }
```

- [ ] **Step 1: Viết test lỗi**

```js
test('offer sent time from expiresAt', () => assert.equal(offerSentAt(50_000, 15), 35_000));
test('two active orders on one driver are counted', () => {
  const s = [[{ id: 'o1', driverId: 'd1', status: 'ASSIGNED' }, { id: 'o2', driverId: 'd1', status: 'PICKED_UP' }],
             [{ id: 'o3', driverId: 'd2', status: 'ASSIGNED' }]];
  assert.equal(maxDriversWithTwoActive(s), 1);
});
```

- [ ] **Step 2:** `node --test tests/perf/test/e2e3-pure.test.mjs` phải FAIL. **Step 3:** Viết hai hàm. **Step 4:** Chạy lại, phải PASS.
- [ ] **Step 5:** Viết `e2-rush.mjs`.
  - Chuẩn bị: `restartGateway()`, 3.000 tài xế online.
  - Đặt đơn: 40 khách bot Đà Nẵng trong `scripts/demo/data/v1/sim-accounts.json`, mỗi khách đăng nhập một lần. Mỗi 375 ms đặt một chuyến xe ôm tiền mặt (đủ 800 chuyến trong 300 s), điểm đón và điểm đến lấy bằng `pickRidePoints`.
  - `t0` là lúc nhận phản hồi 201.
  - `assignedMs`: thời điểm `cityWatch` thấy `OrderStatusChanged` với `to === 'ASSIGNED'` của đơn đó, trừ `t0`.
  - `firstOfferMs`: cứ 200 ms đọc Redis `HGET <key lời mời của đơn> expiresAt` (lấy tên khóa từ `packages/realtime`) cho các đơn chưa có lời mời, rồi tính bằng `offerSentAt`.
  - Sau 120 s mà đơn chưa ASSIGNED thì tính là `unmatched`.
  - `errorRate = (create không phải 201 + đơn FAILED) / 800`.
  - `surgeTimeline`: đọc `snapshot` mỗi 3 s.
  - Lượt thiếu cung: publish `{"cmd":"peak","city":"danang","fraction":0.8,"orders":0}`, đặt 300 chuyến trong 60 s, ghi `surgeTimeline` và `assignedMs`, rồi publish `{"cmd":"peak-end","city":"danang"}`.
  - `roleGuard`: 100 lời gọi không token tới `GET /api/v1/orders`, 100 lời gọi accept offer bằng token khách, 100 lời gọi `GET /api/v1/admin/live/snapshot` bằng JWT ký sai secret. `refused` đếm số mã 401 hoặc 403.
- [ ] **Step 6:** Viết `e3-race.mjs`.
  - Chuẩn bị: `pnpm demo:reset` (gọi qua `execFileSync`), seed lại, 3.000 tài xế online, `restartGateway()`.
  - Đặt 150 chuyến cùng lúc bằng `Promise.all`.
  - 3 s sau, gọi `demoAction(admin, 'kill-dispatcher', {instance: 'dispatch-1'})` và đặt `killAtMs`.
  - `reclaimMs`: cứ 250 ms đọc `metricSum(dispatchMetrics('dispatch-2'), 'dispatch_reclaims_total')`. Lần đầu giá trị tăng, lấy thời điểm đó trừ `killAtMs`.
  - Mỗi 1 s lấy `listAdminOrders`, đưa vào `maxDriversWithTwoActive`.
  - `settledWithinS`: lúc cả 150 đơn đều thuộc `ASSIGNED`, `PICKED_UP`, `DELIVERED`, `CANCELLED` hoặc `FAILED`.
  - `doubleAssignedOrders`: dùng đúng bất biến của `tests/e2e/api/13-no-double-assign.test.mjs`.
- [ ] **Step 7:** `node tests/perf/run.mjs --dry E2 E3` in kế hoạch rồi thoát 0.
- [ ] **Step 8:** Commit, message: `test(perf): e2 lunch rush with surge and role guard, e3 race and dispatcher kill`.

---

### Task 5: E4 (mất sóng, thêm Huế) và E5 (sập chat)

**Files:**
- Create: `tests/perf/experiments/e4-deadzone-hue.mjs`, `tests/perf/experiments/e5-chat.mjs`
- Test: `tests/perf/test/e4e5-pure.test.mjs`

**Interfaces:**
- Consumes: Task 3 và 4; `live.mjs` (`driverTakesOrder`, `bookRide`, `driverStatus`, `waitStatus`, `setBots`, `startBots`, `HUE`, `DANANG`); `tests/e2e/helpers/fixtures.mjs` (helper đặt đơn đồ ăn tiền mặt có sẵn) và `docker.mjs` (stop/start service).
- Produces:
  - `replayBatch(route: [lat,lng][], n=15, endMs, stepMs=3000) -> {pings:[{lat,lng,recordedAtMs}]}`, các điểm nằm trên polyline và cách nhau đều.
  - `countCrossCity(items, expectedCity) -> number`.
  - Schema:

```json
"E4": { "target": {"replayMs": 5000}, "deadZoneS": 45, "statusDuringSilence": ["PICKED_UP"], "replayPoints": 15, "replayStatus": 202,
  "replayMs": 0, "tripOutcome": "DELIVERED", "fleet": {"botsSilenced": 200, "greyPeak": 0, "greyAfter60s": 0},
  "hue": {"orders": 50, "matched": 0, "crossCityLeaks": 0, "codeChanges": 0}, "met": true },
"E5": { "target": {"successRate": 0.999}, "orders": 1000, "chatStoppedAtOrder": 500, "succeeded": 0, "successRate": 0,
  "chatDuringOutageMs": {"n":0,"p50":0,"p95":0,"p99":0,"max":0}, "chatDuringOutageStatuses": {}, "met": true }
```

- [ ] **Step 1: Viết test lỗi**

```js
test('replay batch has 15 ordered points on the route', () => {
  const b = replayBatch([[16.05, 108.2], [16.06, 108.21]], 15, 100_000, 3000);
  assert.equal(b.pings.length, 15);
  assert.equal(b.pings.at(-1).recordedAtMs, 100_000);
  assert.ok(b.pings.every((p, i) => i === 0 || p.recordedAtMs - b.pings[i - 1].recordedAtMs === 3000));
});
test('cross-city items are counted', () =>
  assert.equal(countCrossCity([{ cityId: 'danang' }, { cityId: 'hue' }, {}], 'danang'), 1));
```

- [ ] **Step 2:** Chạy `node --test tests/perf/test/e4e5-pure.test.mjs`, phải FAIL. **Step 3:** Viết hai hàm. **Step 4:** Chạy lại, phải PASS.
- [ ] **Step 5:** Viết `e4-deadzone-hue.mjs`.
  - **(a) Một tài xế mất sóng.**
    - Chuẩn bị: bot về 0, có thêm 20 probe, làm như flow 7 và `12-offline-replay`.
    - Tài xế `driver1` nhận một chuyến rồi báo PICKED_UP.
    - Im lặng 45 s. Trong lúc đó, cứ 5 s đọc trạng thái đơn một lần và ghi vào `statusDuringSilence`.
    - Gửi lô 15 điểm bằng `replayBatch`. `replayMs` là thời gian khứ hồi HTTP của lô này.
    - Báo DELIVERED.
  - **(b) Mất sóng cả đội bot.**
    - Bật lại 3.000 tài xế, rồi gọi `demoAction('dead-zone', {count: 20, seconds: 45})`. Mỗi container load nhận lệnh này, nên tổng cộng 200 bot im lặng.
    - Từ `snapshot`, đếm `greyPeak` (số tài xế hiện mất sóng cao nhất) và `greyAfter60s`.
  - **(c) Thêm Huế.**
    - Gọi `demoAction('city', {id: 'hue', enabled: true})`, rồi `startBots(admin, 'hue', 60)`. Driver-bot chính có tài khoản Huế; các container load không có nên bỏ qua lệnh.
    - Đặt 50 chuyến từ khách bot Huế.
    - `matched`: số đơn tới được ASSIGNED.
    - `crossCityLeaks`: cộng hai nguồn. Một là `countCrossCity` trên `cityWatch(admin, 'danang')` trong lúc chạy. Hai là số đơn Huế có tài xế không thuộc tài khoản `bot-hue-*`.
    - `codeChanges`: số dòng của `git diff --stat HEAD -- apps packages`.
    - Dọn: `demoAction('city', {id: 'hue', enabled: false})` rồi `git checkout config/cities.json`.
- [ ] **Step 6:** Viết `e5-chat.mjs`.
  - Chuẩn bị: `pnpm demo:reset`, `restartGateway()`.
  - Đặt 1.000 đơn đồ ăn tiền mặt bằng helper có sẵn. Rải đều trên các món và quán để không hết kho (mỗi món có 1.000 phần), dùng khách bot có địa chỉ kèm tọa độ.
  - Tới đơn 500 thì dừng `chat-review-service`. Trong lúc chat dừng, cứ 1 s gọi API chat của một đơn, ghi thời gian và mã trả về.
  - Một đơn tính là thành công khi checkout trả 201 và sau 60 s đơn không ở FAILED.
  - Bật chat lại ở cuối.
- [ ] **Step 7:** Chạy `node tests/perf/run.mjs --dry E4 E5`, phải thoát 0. **Step 8:** Commit, message: `test(perf): e4 dead zone and hue onboarding, e5 chat outage`.

---

### Task 6: Chạy đo trên stack Docker và chụp lại ảnh demo

Bước này cần người dùng bật Docker Desktop. Nếu Docker chưa chạy, dừng lại và báo người dùng.

**Files:**
- Create: `tests/perf/results/2026-12-10/{results.json, runs/*.json, env.json}`, `docs/se403/figures/screens/*.png`

- [ ] **Step 1:** Ghi `env.json`:
  - cấu hình máy, lấy bằng `Get-CimInstance Win32_Processor`, `Win32_ComputerSystem`, `docker version`, `docker info` (CPU và RAM cấp cho Docker), `node -v`;
  - commit hash hiện tại.
- [ ] **Step 2:** `docker compose up -d --build` cho mọi service trừ `sonarqube` và `sonarqube-db`. Sau đó `pnpm demo:reset`, rồi `node tests/perf/seed-drivers.mjs --count 3000 --containers 10 --probes 20`, rồi `docker compose -f docker-compose.yml -f tests/perf/docker-compose.perf.yml up -d --build load-01 load-02 load-03 load-04 load-05 load-06 load-07 load-08 load-09 load-10`. Kiểm: mọi container healthy hoặc running.
- [ ] **Step 3:** `node tests/perf/run.mjs E1 E2 E3 E4 E5`. Lượt nào `script-error` thì sửa script (commit riêng), chạy lại đúng thí nghiệm đó, tối đa 3 lần. Lượt "Not met" thì giữ nguyên, không chạy lại để đẹp số.
- [ ] **Step 4:** Chụp lại ảnh demo trên máy (có nền bản đồ):
  - chạy `pnpm --filter web exec playwright test -c ../../tests/e2e/playwright.evidence.config.ts`;
  - chép các ảnh cần cho slide 20, 21 và phụ lục A7 vào `docs/se403/figures/screens/`, đặt tên `<luồng>-<bước>.png`;
  - sau đó `git status docs/e2e-evidence`. File có commit nào bị đổi thì `git restore` lại; thư mục mới do lần chạy này sinh ra thì xóa;
  - nếu chụp không được thì chép từ `docs/e2e-evidence/2026-12-09/` và ghi lý do vào `docs/se403/figures/screens/SOURCE.md`.
- [ ] **Step 5:** Dọn:
  - `docker compose -f docker-compose.yml -f tests/perf/docker-compose.perf.yml stop load-01 load-02 load-03 load-04 load-05 load-06 load-07 load-08 load-09 load-10`;
  - `pnpm demo:reset`;
  - `git checkout config/cities.json`;
  - `git status` không còn file lạ ngoài `results/` và `figures/screens/`.
- [ ] **Step 6:** Commit `tests/perf/results/2026-12-10/*` và `docs/se403/figures/screens/*`, message: `test(perf): e1-e5 results on the merged docker stack`.

---

### Task 7: Sơ đồ kiến trúc của hệ thống đã gộp

**Files:**
- Create: `docs/se403/build/render_figures.py`, chép từ `D:\Document\Lab1\gofood-se403-v2fix\scripts\render_diagrams.py`
- Create: `docs/se403/figures/{c4-l1-context, c4-l2-container, c4-l3-dispatch, deployment, seq-matching-offer, seq-gps-realtime, state-machine, utility-tree}.png`

**Interfaces:**
- Produces: `python docs/se403/build/render_figures.py --diagrams` ghi 8 file trên. `--check` thoát 1 nếu thiếu file hoặc file nhỏ hơn 20 KB.

- [ ] **Step 1:** Chép script, đổi đường ra thành `docs/se403/figures/`, đổi thẻ đầu hình thành `CMU-SE 403 | FoodieGo`.
- [ ] **Step 2:** Sửa từng hàm `render_*` cho khớp mã. Nội dung mỗi hình:
  - **L2 Container:** web :8080; gateway :3000; identity :3001; restaurant :3002; order :3003; inventory :3004; payment :3005; chat-review :3006; location :3007; dispatch-1 và dispatch-2 :3008; realtime-gateway :3009; driver-bot; Postgres; Redis; RabbitMQ; Prometheus và Grafana.
    - Phần mới tô teal.
    - Đường đi: RabbitMQ chở `OrderStatusChanged` và các sự kiện saga. Redis chở GEO, khóa, fencing token, hàng đợi, lời mời và pub/sub realtime.
  - **L3 dispatch-service:** consumer, hàng đợi có hạn thuê (Lua), bộ quét reclaim 500 ms, matcher (2/5/8 km), lời mời 15 s, tăng giá mỗi 3 s, quét đơn kẹt 30 s, API admin và demo, `/metrics`, nhịp tim `PX 3000`.
  - **Deployment:** một máy Docker Compose với 21 container; một khung mờ "production direction" (TLS, mỗi thành phố một dispatch, Redis/RabbitMQ/Postgres có bản dự phòng), ghi rõ "design only".
  - **Seq ghép đơn:** `OrderStatusChanged(SEARCHING_DRIVER)` → `ZADD pending` → claim có hạn thuê → `GEOSEARCH` → khóa tài xế → `INCR fencing` → `DispatchOffer` → accept → `/internal/orders/:id/assign {fencingToken}` → câu UPDATE có điều kiện `token > dispatch_fencing_token`.
  - **Seq GPS:** ping → gateway → location (kiểm bbox, tốc độ 120 km/h, giữ bản mới nhất) → `GEOADD` và `PUBLISH` → realtime-gateway gửi lô tối đa 10 lần/giây → web; client tự nối lại với độ trễ tăng dần, rớt thì hỏi lại mỗi 5 s.
  - **State machine:** 7 trạng thái với các chuyển hợp lệ như `apps/order-service`.
  - **Utility tree:** QA-01..08 như báo cáo cũ.
- [ ] **Step 3:** Chạy `--diagrams` rồi `--check`, phải thoát 0.
- [ ] **Step 4:** Mở cả 8 PNG xem bằng mắt: chữ không chồng nhau, không cắt chữ, nhãn đúng cổng và tham số.
- [ ] **Step 5:** Commit script và 8 PNG, message: `docs(se403): architecture diagrams of the merged system`.

---

### Task 8: Biểu đồ từ kết quả đo

**Files:**
- Modify: `docs/se403/build/render_figures.py` (thêm `--charts <results.json>`)
- Create: `tests/perf/test/fixtures/results.sample.json` (đúng schema E1 đến E5 ở Task 3–5, số giả có đánh dấu `"sample": true`)
- Create: `docs/se403/figures/{chart-e1-throughput, chart-e1-map-latency, chart-e1-cpu, chart-e2-match-time, chart-e2-surge, chart-e3-failover}.png`

- [ ] **Step 1:** Viết fixture. Chạy `--charts tests/perf/test/fixtures/results.sample.json`, kết quả mong đợi: 6 PNG, mỗi hình có dấu chìm "SAMPLE DATA".
- [ ] **Step 2:** Nội dung từng biểu đồ, mọi biểu đồ có đường mục tiêu nét đứt:
  - throughput: `acceptedPerS` theo `timeline`, có đường 1.000;
  - map latency: p50, p95 và p99 theo bậc, có đường 2.000 ms;
  - cpu: cột ngang `cpuPctAvg` theo container, lấy 12 container cao nhất;
  - match time: p50 và p95 của `firstOfferMs` và `assignedMs`, có đường 10 s;
  - surge: hai đường, lượt thường và lượt thiếu cung;
  - failover: dòng thời gian của E3 (kill, reclaim, settled), có đường 10 s.
- [ ] **Step 3:** Khi đã có `tests/perf/results/2026-12-10/results.json` (Task 6), chạy lại với file đó. Kiểm: không còn dấu "SAMPLE DATA", và `--check` thoát 0.
- [ ] **Step 4:** Commit fixture, script và 6 PNG, message: `docs(se403): charts from the e1-e5 results`.

---

### Task 9: Nội dung báo cáo: front matter, §0 Kickoff, §1 Drivers, ADR

**Files:**
- Create: `docs/se403/report/00-kickoff.md`, `01-drivers.md`, `adr/ADR-001.md` … `adr/ADR-009.md`, `adr/mapping.md`
- Create: `docs/se403/build/lint_content.py`

**Interfaces:**
- Consumes: `docs/se403/baseline/report.md` (Task 1), `docs/v2-integration-status.md`, `docs/superpowers/specs/2026-12-09-gofood-v2-live-merge-design.md`, `docs/ADR/*`.
- Produces: `python docs/se403/build/lint_content.py [files…]` thoát 1 và in `file:line: term` khi gặp một trong hai lỗi sau.
  - **Có từ cấm** (không phân biệt hoa thường): `broker-geo-store`, `run-native`, `store-adapter`, `redis-resp`, `verify-qa`, `stand-in store`, `in-memory store`, `dual-mode`, `51/51`, `600 simulated`, `prototype's own test client`, và các cổng `4000`, `4001`, `4002`, `4003`, `4004` (khớp riêng con số, có ranh giới từ).
  - **Thiếu từ bắt buộc** của file đó:
    - `01-drivers.md`: `QA-01` đến `QA-08`, `BG-01` đến `BG-05`;
    - `02-design.md`: `location-service`, `dispatch-service`, `realtime-gateway`, `driver-bot`, `3007`, `3008`, `3009`, `fencing`, `15 s`, `500 ms`;
    - `03-atam.md`: `R1` đến `R10`;
    - `04-prototype-evidence.md`: `E1` đến `E5`, `125/125`, `8/8`, `13/13`, `11/11`;
    - `adr/`: đủ 9 file.

- [ ] **Step 1:** Viết `lint_content.py`. Chạy trên một file tạm chứa `port 4002`, phải thoát 1. Chạy trên file sạch, phải thoát 0.
- [ ] **Step 2:** Viết `00-kickoff.md`, giữ khung của §0 cũ:
  - vai trò nhóm, chép nguyên;
  - tóm tắt bài toán 5 câu, kể như một hệ thống FoodieGo;
  - ASM-01..10, cập nhật các chỗ lệch: tiền mặt là luồng chính, tài xế dùng trình duyệt nhưng gửi GPS thật;
  - §0.4 Repository Structure viết lại theo cây thật: `apps/*` (13 app), `packages/*`, `infrastructure/postgres/migrations` (tới `020_v2_live_dispatch.sql`), `tests/e2e/{api,destructive,browser,evidence}`, `tests/perf`, `config/cities.json`.
- [ ] **Step 3:** Viết `01-drivers.md`: chép §1 cũ, chỉ sửa chỗ lệch với mã. Ví dụ ràng buộc TC-03 ghi Node.js 20 (`node:20-alpine`), ghép đơn theo lời mời 15 s, giá theo km nhân hệ số tăng giá.
- [ ] **Step 4:** Viết 9 ADR, giữ khung Context / Options / Decision / Consequences / ASR / Re-evaluation.
  - Sửa Decision và Consequences cho khớp hiện thực: hạn thuê 2 s, quét 500 ms, fencing token kiểm ở tầng lưu trữ bằng UPDATE có điều kiện, `driver_trail` xóa sau 30 ngày, Redis GEO không dùng PostGIS.
  - ADR-005 ghi "Superseded by ADR-008".
  - `mapping.md`: bảng đối chiếu ADR-001..009 với `docs/ADR/*` của repo (gồm 004, 008, 009 trùng số và `010-live-location-dispatch.md`).
- [ ] **Step 5:** Chạy `python docs/se403/build/lint_content.py docs/se403/report/00-kickoff.md docs/se403/report/01-drivers.md docs/se403/report/adr/*.md`, phải thoát 0.
- [ ] **Step 6:** Commit, message: `docs(se403): report kickoff, drivers and adrs for the merged system`.

---

### Task 10: Nội dung báo cáo: §2 Design (view, sơ đồ, bảng mã ↔ kiến trúc)

**Files:**
- Create: `docs/se403/report/02-design.md`

**Interfaces:**
- Consumes: hình ở Task 7, chèn bằng cú pháp `![Figure caption](../figures/<name>.png)` mà `build_report.py` sẽ hiểu (Task 14); `lint_content.py` (Task 9).

- [ ] **Step 1:** Viết §2 theo khung cũ:
  - tactic theo ASR;
  - so sánh 3 style, giữ phân tích cũ, phần "đã chọn" mô tả hệ thống thật;
  - so sánh công nghệ (broker, geo index, kênh realtime);
  - state machine;
  - danh mục view kèm lời dẫn;
  - kiểm giao thức và đường lỗi;
  - các sơ đồ C4 L1, L2, L3, deployment và hai sequence.
- [ ] **Step 2:** Thêm mục "Code-to-architecture mapping": bảng `Building block | Path | Responsibility`, mỗi container một dòng với đường dẫn thật (ví dụ `apps/dispatch-service/src/queue.js`: hàng đợi có hạn thuê, script Lua). Mỗi đường dẫn phải tồn tại; kiểm bằng `Test-Path` trên từng dòng.
- [ ] **Step 3:** Chạy `python docs/se403/build/lint_content.py docs/se403/report/02-design.md`, phải thoát 0. **Step 4:** Commit, message: `docs(se403): report design views and code mapping`.

---

### Task 11: Nội dung báo cáo: §3 ATAM, §5 Lessons, §6 kế hoạch thuyết trình, nhật ký AI, phụ lục

**Files:**
- Create: `docs/se403/report/03-atam.md`, `05-lessons-defense.md`, `06-presentation-plan.md`, `ai-log.md`

- [ ] **Step 1:** Viết `03-atam.md`:
  - sensitivity và trade-off;
  - 3 phân tích ATAM cũ, bằng chứng dẫn về E1–E5 (`see Section 4, E2`);
  - sổ rủi ro;
  - bảng R1–R10 chép đúng trạng thái trong `docs/v2-integration-status.md`: R7 "only `chat_review` schema split; the rest design only", R10 "design only";
  - peer review, chép nguyên bản cũ;
  - tiến hóa v1 → v2. Đây là chỗ duy nhất được kể bản mẫu `gofood-se403-v2fix` như lịch sử, và không ghi đường dẫn mã của bản mẫu.
- [ ] **Step 2:** Viết `05-lessons-defense.md`:
  - bài học khi gộp bản mẫu vào hệ thống thật;
  - các lỗi tìm thấy khi chạy thật (C1, I1–I6, CORS cổng 80, 400 cho id không phải UUID, mốc tốc độ, 4403, `COD_PENDING`) lấy từ `v2-integration-status.md`;
  - "If we started again";
  - phụ lục B: bộ câu hỏi vấn đáp, 3 câu bắt buộc và 6 mức Bloom, sửa câu trả lời theo hệ thống thật;
  - phụ lục C: chép nguyên;
  - phụ lục D: chép nguyên.
- [ ] **Step 3:** Viết `06-presentation-plan.md` (khung 24 slide và người nói như mục 6.6 của spec). Viết `ai-log.md`: chép 18 mục cũ, thêm các mục của đợt gộp soạn từ `git log` ngày 09/12/2026 và từ spec live merge (công cụ, việc giao, giữ hay bỏ).
- [ ] **Step 4:** Chạy `python docs/se403/build/lint_content.py docs/se403/report/03-atam.md docs/se403/report/05-lessons-defense.md docs/se403/report/06-presentation-plan.md`, phải thoát 0. **Step 5:** Commit, message: `docs(se403): report atam, lessons, presentation plan and ai log`.

---

### Task 12: Nội dung báo cáo: §4 M4 hệ thống chạy thật và bằng chứng QA

Làm sau Task 6 và Task 8.

**Files:**
- Create: `docs/se403/report/04-prototype-evidence.md`

- [ ] **Step 1:** Viết §4:
  - **Runtime:** compose, 21 container, tham chiếu `env.json`, cách chia 10 container tải.
  - **Lệnh chạy lại:** stack, `demo:reset`, unit, e2e, perf.
  - **Bảng bộ test:** unit theo gói, API 125/125, destructive 8/8, Playwright 13/13, evidence 11/11, chép từ `v2-integration-status.md`.
  - **E1–E5:** mỗi thí nghiệm có mục tiêu, cách đo, bảng số lấy từ `results.json`, biểu đồ và kết luận Met hoặc Not met. Có ghi số lần chạy và các thay đổi cấu hình trong `meta`.
  - **11 luồng có video:** link Release.
  - **Hạn chế còn lại:** chép từ status doc.
- [ ] **Step 2:** Chạy `python docs/se403/build/lint_content.py docs/se403/report/04-prototype-evidence.md`, phải thoát 0. **Step 3:** Commit, message: `docs(se403): report m4 evidence from the docker run`.

---

### Task 13: Kịch bản slide `slides.yaml`

**Files:**
- Create: `docs/se403/slides.yaml`

**Interfaces:**
- Produces: YAML nhiều document, mỗi document là một slide:

```yaml
n: 12                         # số thứ tự, hoặc "A1".."A7" cho phụ lục
section: Architecture         # tên section trong PowerPoint
layout: diagram               # title | cards | table | diagram | twocol | screens | results | closing
eyebrow: "04 · ARCHITECTURE · BUILDING BLOCKS"
title: "The building blocks, with new ones marked"
speaker: Đức
image: figures/c4-l2-container.png      # diagram/twocol/screens: 1 ảnh, screens: danh sách ảnh
cards: [{ head: "...", body: "..." }]   # cards: 2-4 thẻ; twocol: 2-4 thẻ bên phải
table: { header: [...], rows: [[...]] } # table
results: E1..E5                          # results: lấy bảng từ results.json, không gõ số tay
notes: |
  Speaker: Đức. ...
```

  Giới hạn ký tự (do `build_deck.mjs` kiểm): `title` ≤ 60, `eyebrow` ≤ 48, `head` ≤ 40, `body` ≤ 170, mỗi ô bảng ≤ 90.

- [ ] **Step 1:** Viết 24 slide chính và 7 slide phụ lục theo khung ở mục 6.6 của spec. Dùng `docs/se403/baseline/slides.md` làm gốc văn phong (theo /humanizer: câu ngắn, không thổi phồng).
  - Slide 11, 12, 14, 15, 16, 17, 20, 21, 22, 23 và phụ lục viết lại theo hệ thống gộp.
  - Slide 22 dùng `layout: results`.
- [ ] **Step 2:** Lint: trích mọi chuỗi trong YAML ra file tạm, chạy `lint_content.py` trên đó; phải thoát 0. Đếm document trong YAML phải bằng 31.
- [ ] **Step 3:** Commit, message: `docs(se403): slide script for the merged system`.

---

### Task 14: Bộ sinh báo cáo `build_report.py` và cập nhật mục lục

**Files:**
- Create: `docs/se403/build/build_report.py` (chép từ `gofood-se403-v2fix/scripts/build_docx.py`)
- Create: `docs/se403/build/office.ps1`

**Interfaces:**
- Consumes: `docs/se403/report/**`, `docs/se403/figures/*.png`, `tests/perf/results/2026-12-10/results.json`.
- Produces:
  - `python docs/se403/build/build_report.py [--out <path>]`, mặc định ghi `D:\Document\Lab1\FoodieGo_SE403_Architecture_Report.docx`;
  - `office.ps1 -UpdateToc <docx>`: Word cập nhật trường TOC, lưu, xuất `<docx>.pdf`;
  - `office.ps1 -ExportSlides <pptx> -OutDir <dir>`: PowerPoint xuất PNG 1280×720 cho từng slide.

- [ ] **Step 1:** Chép script và đổi nguồn:
  - `docs/00..06` → `docs/se403/report/00..06`;
  - `adr/ADR-00X.md` → `docs/se403/report/adr/`, thêm `mapping.md` ngay sau ADR-009;
  - `ai-log.md` → `docs/se403/report/ai-log.md`;
  - `DIAGRAMS_DIR` → `docs/se403/figures`;
  - JSON → `results.json` mới.
  - Bỏ `OUT_COPY`. Bìa đổi thành "FoodieGo: Real-Time Food Delivery and Motorbike Rides — Software Architecture Document". Bảng roadmap đổi tên file nguồn.
  - `build_json_evidence_summary` in bảng E1–E5 (mục tiêu, đo được, Met hoặc Not met) từ JSON mới.
  - Ảnh chèn bằng cú pháp `![caption](../figures/x.png)` trong Markdown, đánh số hình tự động. Hiện script chèn ảnh cứng theo danh sách: đổi sang đọc từ Markdown, bỏ danh sách cứng.
- [ ] **Step 2:** Viết `office.ps1`. Đóng COM trong khối `finally`. Mở file read-only khi chỉ xuất.
- [ ] **Step 3:** Chạy `build_report.py --out C:\…\scratchpad\report-test.docx` trên các file Markdown đã có, rồi `office.ps1 -UpdateToc`. Kiểm:
  - file mở được trong Word;
  - mục lục có §0–§6 và phụ lục A–D;
  - số hình liên tục;
  - tiêu đề §4 là "Milestone 4: Prototype — The Merged FoodieGo Stack and Measured QA Evidence";
  - chuỗi `[TEAM TO FILL]` không xuất hiện.
- [ ] **Step 4:** Commit, message: `docs(se403): report generator and office helpers`.

---

### Task 15: Bộ sinh slide `build_deck.mjs`

**Files:**
- Create: `docs/se403/build/build_deck.mjs`
- Test: `docs/se403/build/test/deck.test.mjs`

**Interfaces:**
- Consumes: `docs/se403/slides.yaml`, `docs/se403/figures/**`, `results.json`.
- Produces:
  - `node docs/se403/build/build_deck.mjs [--out <path>]`, mặc định ghi `D:\Document\Lab1\FoodieGo_SE403_Presentation.pptx`;
  - export `validateSlide(slide) -> string[]` (danh sách lỗi);
  - export `resultsRows(results, ids) -> string[][]`: mỗi thí nghiệm một dòng, cột theo thứ tự `[Experiment (QA), Target, Measured, Result]`, cột Result là `Met` hoặc `Not met`.

- [ ] **Step 1: Viết test lỗi**

```js
test('title over 60 chars is rejected', () =>
  assert.ok(validateSlide({ n: 3, layout: 'cards', title: 'x'.repeat(61), cards: [{ head: 'a', body: 'b' }] }).length > 0));
test('unknown layout is rejected', () => assert.ok(validateSlide({ n: 1, layout: 'fancy', title: 't' }).length > 0));
test('results rows come from json', () => {
  const r = JSON.parse(fs.readFileSync('tests/perf/test/fixtures/results.sample.json', 'utf8'));
  const rows = resultsRows(r, ['E1']);
  assert.equal(rows.length, 1); assert.match(rows[0][3], /^(Met|Not met)$/);
});
```

- [ ] **Step 2:** `node --test docs/se403/build/test/deck.test.mjs` phải FAIL. **Step 3:** Viết `build_deck.mjs`. **Step 4:** Chạy lại, phải PASS.
  - Theme: `dk1 13233A`, `lt1 F6F4EF`, `dk2 4C5767`, `lt2 DFDFDD`, `accent1 A64D00`, `accent2 E8710A`, `accent3 F59A45`, `accent4 44505F`, `accent5 6B7785`, `accent6 B9C6D6`; font Arial; `LAYOUT_WIDE`.
  - Layout `title` và `closing`: nền `13233A`. Mọi layout khác: nền `F6F4EF`, eyebrow `A64D00` 12pt in hoa, title `13233A` 36pt bold ở cùng một vị trí. Thẻ nền `FCFCFA`, viền `D3DAE2`, bo góc. Không sọc màu ở mép thẻ.
  - Số trang trên layout; ghi chú vào `addNotes`; mỗi slide có `sectionTitle`.
  - Theo đúng "Structured decks" của skill pptx, kể cả `applyTheme`.
  - Chạy `validateSlide` cho mọi slide trước khi dựng. Có lỗi thì in lỗi và thoát 1.
- [ ] **Step 5:** Dựng ra scratchpad. Chạy `python <skill pptx>/scripts/office/validate.py <out>.pptx`, phải PASS. Chạy `office.ps1 -ExportSlides`, phải ra 31 PNG.
- [ ] **Step 6:** Commit, message: `docs(se403): deck generator`.

---

### Task 16: Soát toàn bộ và giao file

**Files:**
- Create: `docs/se403/build/check_numbers.py`
- Output: `D:\Document\Lab1\FoodieGo_SE403_Architecture_Report.docx`, `D:\Document\Lab1\FoodieGo_SE403_Presentation.pptx`

- [ ] **Step 1:** Viết `check_numbers.py`.
  - Lấy mọi số có từ 2 chữ số trở lên, hoặc có dấu phần trăm, ms, s (ví dụ `2,355 ms`, `99.9%`, `125/125`), trong `04-prototype-evidence.md` và `slides.yaml`.
  - Chuẩn hóa dấu phân cách hàng nghìn và kiểm số đó có mặt trong một trong các nguồn: `results.json` (mọi giá trị số, làm tròn tới đơn vị hiển thị), `env.json`, `docs/v2-integration-status.md`, `docs/e2e-evidence/2026-12-09/README.md`, hoặc danh sách số thiết kế trong spec (15, 2, 500, 120, 3007, 3008, 3009, 3000, 8080, 1000, 10, 45, 30, 800, 3000…).
  - Số không có nguồn thì in `file:line: value` và thoát 1.
  - Test: thêm `12,345 ms` vào một bản sao tạm, phải thoát 1.
- [ ] **Step 2:** Chạy `lint_content.py` trên toàn bộ `docs/se403/report/**` và nội dung `slides.yaml`, phải thoát 0. Chạy `check_numbers.py`, phải thoát 0.
- [ ] **Step 3:** Dựng thật:
  - `python docs/se403/build/build_report.py`, sau đó `office.ps1 -UpdateToc`;
  - `node docs/se403/build/build_deck.mjs`, sau đó `validate.py`, sau đó `office.ps1 -ExportSlides` vào scratchpad.
- [ ] **Step 4:** Soát hình ảnh bằng một subagent mới. Đưa cho nó 31 PNG và PDF của báo cáo. Danh sách soát: chữ tràn hoặc bị cắt, chồng hình, lệch lề, chữ nhỏ, số bị tách khỏi đơn vị. Sửa nguồn, dựng lại, soát lại các slide đã sửa.
- [ ] **Step 5:** Kiểm theo đề bài, mỗi mục ghi trang hoặc slide: ≥ 6 QA scenario đủ 6 phần, utility tree, C4 L1/L2/L3, deployment, ≥ 5 ADR, ATAM ≥ 3 scenario, có risk/sensitivity/trade-off, Design v2, số đo chứng minh ≥ 2 QA, đánh giá đóng góp, phụ lục AI. Ghi kết quả vào `docs/se403/CHECKLIST.md`.
- [ ] **Step 6:** Kiểm hai file cũ trong `D:\Document\Lab1` có SHA256 không đổi so với lúc bắt đầu (ghi ở Task 1).
- [ ] **Step 7:** Commit `check_numbers.py`, `CHECKLIST.md` và mọi bản sửa nguồn, message: `docs(se403): number check and submission checklist`.

---

## Thứ tự và song song

- **Đợt 1** (song song): Task 1, 2, 7.
- **Đợt 2** (song song): Task 3, 9, 10, 11, 14. Task 13 viết nháp; slide 22 dùng `layout: results` nên không cần số.
- **Đợt 3:** Task 4 và 5 (song song với nhau); Task 8 Step 1–2 (fixture và biểu đồ mẫu); sau đó Task 15, vì test của nó đọc fixture này.
- **Đợt 4:** Task 6, cần Docker. Hỏi người dùng bật Docker Desktop.
- **Đợt 5:** Task 8 (Step 3), Task 12, hoàn thiện Task 13.
- **Đợt 6:** Task 16. Sau đó gửi người dùng bản dựng đầu tiên kèm các file Markdown và YAML để duyệt.
- **Review:** mỗi task có một subagent Sonnet (medium) làm. Một subagent Sonnet (low) review tổng sau đợt 6. Claude chính review lượt cuối trước khi giao.
