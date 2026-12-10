# Thiết kế: soạn lại báo cáo và slide SE403 theo FoodieGo đã gộp v2

Ngày 09/12/2026. Nhánh `feat/v2-update`. Người duyệt: Nguyễn Thế Huy.

## 1. Mục đích

Báo cáo `FoodieGo_to_GoFood_SE403_Supplementary_Report.docx` và slide `FoodieGo_GoFood_Combined_Presentation_VI.pptx` (thư mục `D:\Document\Lab1`) vẫn mô tả GoFood v2 là một **bản mẫu riêng** (`gofood-se403-v2fix`). Bản mẫu đó giữ dữ liệu trong bộ nhớ, chạy ở cổng 4000 đến 4003 và có 600 chấm giả. Mọi số đo tải trong hai file (64.516 tin/giây, 800 đơn, failover 2.355 ms) cũng đo trên bản mẫu này.

Từ ngày 09/12/2026, v2 đã nằm trong FoodieGo thật: location-service, hai bản dispatch, realtime-gateway, driver-bot, `packages/geo`, migration 020, Prometheus và Grafana (xem `docs/v2-integration-status.md`). Đây là mã sẽ nộp ở M5.

Rubric SE403 chấm "code phản ánh đúng kiến trúc" và "có số liệu đo chứng minh ≥ 2 QA". Vì vậy báo cáo và slide phải kể về **một hệ thống duy nhất**, là FoodieGo đã gộp, với số đo lấy trên chính hệ thống đó.

Thành công nghĩa là:
1. Có một file `.docx` (SAD, tiếng Anh) và một file `.pptx` (tiếng Anh, khoảng 24 slide chính cộng phụ lục, cho buổi bảo vệ 20 phút). Cả hai được sinh lại bằng code từ nguồn Markdown nằm trong repo.
2. Mọi con số trong hai file truy được về một file kết quả trong repo: JSON đo mới, `docs/v2-integration-status.md` hoặc `docs/e2e-evidence/2026-12-09/`.
3. Phần kết quả M4 dùng số đo mới, chạy trên stack Docker của FoodieGo đã gộp, ở quy mô mục tiêu đề bài: 3.000 tài xế.

## 2. Mục tiêu, không làm, phản mục tiêu

**Mục tiêu**
- Viết lại báo cáo và slide quanh một FoodieGo hợp nhất. Bỏ cách kể "bản mẫu riêng".
- Đo lại 5 thí nghiệm (E1 đến E5, mục 6.3) trên stack Docker ở quy mô 3.000 tài xế.
- Vẽ lại sơ đồ cho đúng kiến trúc đã gộp. Vẽ biểu đồ từ JSON đo mới.
- Hai file đều sinh lại được bằng một lệnh, để khi số đo đổi chỉ cần chạy lại.

**Không làm**
- `GIAI_THICH_DU_AN.md` (người dùng không chọn).
- Bản tiếng Việt của báo cáo hay slide.
- Sửa mã sản phẩm. Nếu lúc đo lộ ra lỗi sản phẩm thì ghi vào báo cáo như một phát hiện, không sửa trong đợt này. Ngoại lệ: đổi cấu hình (biến môi trường trong compose) để chạy được tải, và phải ghi rõ trong báo cáo.
- Task 14 (VNPay), R7 (tách cơ sở dữ liệu), R10 (TLS, sao lưu, cảnh báo).

**Phản mục tiêu.** Kết quả bị coi là thất bại, dù file vẫn mở được, nếu có một trong các điều sau:
- Có con số không truy được về nguồn, hoặc số đo của bản mẫu cũ bị trình bày như số đo của hệ thống gộp.
- Báo cáo hay slide nói một tính năng chỉ có trên thiết kế (R7, R10, VNPay) là đã chạy.
- Đo không đạt mục tiêu nhưng bị giấu, làm tròn cho đẹp, hoặc đo lại tới khi đạt mà không ghi các lần trước.
- File cũ trong `D:\Document\Lab1` bị ghi đè hay mất.
- Slide có chữ tràn khung, chồng hình, hoặc chữ nhỏ hơn mức đọc được trên máy chiếu.
- Commit có dòng `Co-Authored-By` hoặc nhắc tới AI.

## 3. Ràng buộc

- **Ngôn ngữ:** báo cáo và slide viết tiếng Anh đơn giản, theo văn phong đang dùng trong hai file hiện tại. Mô tả trên slide viết theo /humanizer.
- **Máy đo:** một laptop Windows (Core i5-12450H, 12 luồng, theo ghi chú slide 22 cũ; người làm xác minh lại và ghi cấu hình thật vào JSON). Docker Desktop đã cài nhưng đang tắt, cần bật trước khi đo.
- **Stack:** `docker compose up -d --build`, bỏ sonarqube, rồi `pnpm demo:reset`. Container dịch vụ chạy `node:20-alpine`.
- **Giới hạn của gateway:**
  - `/api/v1/location*` không bị giới hạn theo IP. Location-service giới hạn mỗi tài xế 2 ping/giây và mỗi lô gửi bù 200 điểm.
  - Đăng nhập bị giới hạn bởi `AUTH_RATE_LIMIT_MAX`, mặc định 3.000 lần mỗi phút mỗi IP trong compose.
  - Mọi đường khác chịu giới hạn chung 5.000 lời gọi mỗi 15 phút mỗi IP. Mức này viết cứng trong `apps/gateway/src/app.js:37-43`, không có biến môi trường.
- **Tài khoản bot:**
  - `scripts/demo/generate-realistic-data.js` đang cố định `BOTS = { danang: 300, hue: 60 }`.
  - Email dạng `bot-dn-001`, số đệm 3 chữ số. Số điện thoại khách bot đệm 2 chữ số.
  - Muốn có 3.000 tài xế thì phải nới generator, hoặc thêm một bước seed riêng cho phần đo. Tài khoản thêm phải đi vào bảng `users` với `is_simulated=true`, đăng nhập qua API như bot hiện có, và xóa được bằng một lệnh.
- **Công cụ trên máy:**
  - Có Python 3.14, Node 24, Word, PowerPoint.
  - Chưa cài `python-docx`, `python-pptx`, `pptxgenjs`. Không có LibreOffice. Kiểm tra hình ảnh slide thì xuất PNG qua PowerPoint (COM). Cập nhật mục lục báo cáo qua Word (COM).
- **Quy tắc repo:** commit trên `feat/v2-update`, không dùng `git add -A` (`v2_update/` và `test-results/` là đồ không liên quan). Subject commit viết thường (commitlint). Không có `Co-Authored-By`. Không push lên `real` hay `main`.

## 4. Các cách đã cân nhắc

**Cách dựng file**

| Cách | Lợi | Hại |
|---|---|---|
| Lai: dự thảo .md rồi sửa XML trong file gốc | Giữ đúng giao diện nhóm đã tập | Sửa XML tỉ mỉ, phần mới bị bó trong style cũ |
| **Sinh lại toàn bộ bằng code (ĐÃ CHỌN)** | Cấu trúc tự do. Chạy lại một lệnh khi số đo đổi | Mất phần tinh chỉnh tay, phải dựng lại bảng và bố cục |
| Điều khiển Word và PowerPoint qua COM | Đúng định dạng Office | Chậm, dễ vỡ giữa chừng, khó xem trước |

**Quy mô đo**

| Cách | Lợi | Hại |
|---|---|---|
| **Đúng mục tiêu 3.000 tài xế (ĐÃ CHỌN)** | Trả lời thẳng QA-01 và QA-06 | Laptop có thể quá tải và trượt mục tiêu |
| Quy mô demo 300 đến 600 bot rồi ngoại suy | Nhanh, ổn định | Không chứng minh được 1.000 ping/giây |
| Cả hai mức | Có số cho cả hai điều kiện | Tốn gấp đôi thời gian |

**Mức sửa:** người dùng chọn **tái cấu trúc quanh một hệ thống**, không sửa tại chỗ.

## 5. Các quyết định người dùng đã chốt

1. Phạm vi: báo cáo `.docx` và slide `.pptx`.
2. Ngôn ngữ: giữ tiếng Anh.
3. Mức sửa: tái cấu trúc quanh một FoodieGo hợp nhất.
4. Số đo M4: đo lại trên stack Docker của bản gộp.
5. Cách dựng: sinh lại toàn bộ bằng code.
6. Quy mô đo: đúng mục tiêu 3.000 tài xế. Không đạt thì báo đúng số, kèm cấu hình máy.
7. Trước khi dựng file cuối, gửi bản dự thảo `.md` cho người dùng duyệt (thói quen đã chốt từ 05/12/2026).
8. **Các mục chỉ nhóm biết sự thật** (trọng số đóng góp, peer review bên ngoài, checklist nộp bài kể cả dòng "rehearsal: DONE"): giữ như bản cũ. Chỉ thêm vào nhật ký dùng AI các mục của đợt gộp. Các mục đó soạn từ git log và spec của đợt gộp.
9. **Lịch:** gấp, dưới một tuần. Làm báo cáo và slide song song, không ưu tiên bên nào.
   - Mỗi thí nghiệm chạy một lượt chính. Chỉ chạy lại khi lượt đó hỏng vì lỗi của script đo, và vẫn trong giới hạn 3 lần.
   - Bộ sinh file viết song song với bản dự thảo. Người dùng duyệt dự thảo `.md` cùng bản dựng đầu tiên. Sửa theo góp ý thì chỉ cần chạy lại bộ sinh.

## 6. Thiết kế

### 6.1 Luồng làm việc

```
(1) Đo E1–E5 trên Docker ──► tests/perf/results/<ngày>/results.json
(2) Vẽ sơ đồ + biểu đồ   ──► docs/se403/figures/*.png
(3) Dự thảo nội dung      ──► docs/se403/report/*.md + docs/se403/slides.md   ◄── người dùng duyệt
(4) Sinh file             ──► D:\Document\Lab1\FoodieGo_SE403_Architecture_Report.docx
                              D:\Document\Lab1\FoodieGo_SE403_Presentation.pptx
(5) Soát: số liệu, hình ảnh slide (PNG qua PowerPoint), mục lục (Word)
```

Bước (1) và bước (2) phần sơ đồ chạy song song. Phần biểu đồ của bước (2), cùng mục M4 và các slide kết quả ở bước (3), chờ JSON của bước (1). Các phần khác của (3) viết song song với (1).

### 6.2 Nơi để file

- Nguồn và script nằm trong repo FoodieGo, commit trên `feat/v2-update`:
  - `tests/perf/`: script đo E1 đến E5, README cách chạy, `results/<ngày>/` (JSON thô, log `docker stats`, cấu hình máy).
  - `docs/se403/report/`: các file Markdown của báo cáo, mỗi phần một file.
  - `docs/se403/slides.md`: kịch bản từng slide gồm tiêu đề, nội dung, hình và ghi chú người nói.
  - `docs/se403/figures/`: sơ đồ và biểu đồ PNG.
  - `docs/se403/build/`: script sinh `.docx`, `.pptx` và hình.
- File đầu ra ghi vào `D:\Document\Lab1` với **tên mới**, không đè file cũ:
  - `FoodieGo_SE403_Architecture_Report.docx`
  - `FoodieGo_SE403_Presentation.pptx`
- (Quyết định của Claude) File cũ để nguyên tại chỗ. Bản sao lưu cũ đã có trong `backup-docs-2026-12-08/`.

### 6.3 Đo lại trên stack Docker (E1–E5)

Năm thí nghiệm giữ đúng tên và mục tiêu của Exp 1–5 cũ, để người đọc so được với bản mẫu. Toàn bộ chạy trên stack Docker của FoodieGo đã gộp, đi qua gateway và các API thật.

| Thí nghiệm | QA | Tải | Mục tiêu (lấy từ QA scenario) | Đo gì |
|---|---|---|---|---|
| E1 Luồng GPS | QA-06 | 3.000 tài xế, mỗi người 1 ping/3 s qua gateway (khoảng 1.000 ping/giây), chạy liên tục ít nhất 5 phút | ≥ 1.000 ping/giây được nhận; vị trí lên bản đồ ≤ 2 s (p95) | Ping/giây được nhận và bị từ chối (kèm lý do); p95 thời gian phản hồi của `/location/ping`; độ trễ đầu cuối từ `recordedAtMs` tới lúc client admin nhận khung `LocationUpdated` qua realtime-gateway (p50, p95, p99); CPU và RAM từng container (`docker stats`) |
| E2 Cao điểm trưa và phân quyền | QA-01, QA-07 | 800 đơn trong 5 phút, trong khi E1 vẫn chạy nền | Ghép tài xế ≤ 10 s (p95); lỗi < 1%; mọi lời gọi giả mạo hay sai vai trò bị từ chối | Thời gian từ SEARCHING_DRIVER tới ASSIGNED (p50, p95, max); tỉ lệ lỗi; diễn biến hệ số tăng giá; số lời gọi sai vai trò bị chặn trên tổng số |
| E3 Tranh chấp và sập bộ ghép | QA-03, QA-08 | ≥ 100 đơn đồng thời với 2 bản dispatch; kill dispatch-1 khi đang giữ việc | Không giao trùng; bản còn lại nhận việc ≤ 10 s; mọi đơn tới ASSIGNED hoặc trạng thái kết thúc trong 60 s | Số tài xế có hai đơn đang chạy và số đơn bị gán hai lần (kiểm trong Postgres); thời gian reclaim (lấy từ `/metrics` hoặc Redis); trạng thái cuối của mọi đơn |
| E4 Mất sóng và thêm Huế | QA-02, QA-04 | Tài xế mất sóng 45 s sau khi lấy hàng rồi gửi bù; bật Huế bằng cấu hình | Không hủy chuyến; gửi bù xong ≤ 5 s; Huế chạy mà không sửa mã; không lẫn dữ liệu giữa hai thành phố | Trạng thái đơn trong lúc mất sóng; thời gian xử lý lô gửi bù; số đơn Huế được ghép trên tổng; số khung bị lẫn thành phố |
| E5 Sập chat | QA-05 | Dừng chat-review-service khi đang chạy 1.000 đơn | ≥ 99,9% đơn thành công | Tỉ lệ đơn thành công; thời gian phản hồi của API chat khi dịch vụ chết |

Quy tắc trung thực:
- Mọi lần chạy, kể cả lần trượt mục tiêu và lần hỏng vì lỗi script, đều ghi vào `results/<ngày>/runs/`.
- Báo cáo dùng lần chạy cuối. Báo cáo cũng nói đã chạy bao nhiêu lần và các lần trước khác gì.
- Không đạt mục tiêu thì ghi "Not met" kèm phân tích nút thắt, chẳng hạn container nào ăn hết CPU. Tuyệt đối không sửa mã sản phẩm để cho kịp đạt.
- Đổi cấu hình để chạy được tải (ví dụ `AUTH_RATE_LIMIT_MAX`, số bot) thì ghi giá trị cũ, giá trị mới và lý do.
- JSON ghi kèm cấu hình máy (CPU, RAM, phiên bản Docker, Windows, Node), commit hash và lệnh đã chạy.

Quyết định của Claude sau vòng đọc thử (người dùng xem lại khi đọc):
1. **Giới hạn 5.000 lời gọi/15 phút/IP.**
   - Máy phát tải chạy thành nhiều container trong mạng `foodiego-net`, mỗi container một IP, mỗi container giữ một nhóm tài xế hoặc khách. Số container chọn sao cho không container nào chạm giới hạn.
   - Không sửa gateway, không đi vòng qua gateway.
   - Lý do: ngoài đời 3.000 tài xế dùng 3.000 IP. Chia thành khoảng 10 container vẫn chặt hơn thực tế. Báo cáo ghi rõ cách chia này.
   - Nếu lúc đo vẫn có mã 429 thì đếm là lỗi.
2. **Cấu hình được phép chỉnh khi trượt mục tiêu:**
   - Được: biến môi trường trong compose và tài nguyên cấp cho Docker Desktop (CPU, RAM).
   - Không được: thêm bản sao dịch vụ ngoài kiến trúc đã thiết kế (vẫn đúng 2 bản dispatch), sửa mã, đổi cờ Node.
   - Mỗi thí nghiệm chạy tối đa 3 lần.
3. **E1 luôn chạy theo bậc** 500, 1.000, 2.000, 3.000 tài xế, mỗi bậc ít nhất 2 phút, bậc cuối ít nhất 5 phút. Nhờ vậy, nếu 3.000 không đạt thì vẫn có mức tối đa giữ được để báo.
4. **Tăng giá trong E2.** Với khoảng 3.000 tài xế rảnh, hệ số sẽ đứng ở 1,0, và báo cáo ghi đúng như vậy. Thêm một lượt phụ "thiếu cung" dùng đúng cơ chế nút "Giờ cao điểm" đang có: cho khoảng 80% tài xế offline rồi bắn đơn. Lượt này để biểu đồ hệ số tăng giá có ý nghĩa.
5. **Thời gian ghép trong E2** báo hai số: từ SEARCHING_DRIVER tới lời mời đầu tiên (phần của hệ thống), và từ SEARCHING_DRIVER tới ASSIGNED (gồm thời gian tài xế nghĩ). Tài xế tải dùng đúng mô hình của driver-bot: nhận khoảng 85% lời mời, sau 2 đến 6 giây. Mục tiêu ≤ 10 s (p95) xét trên số thứ hai.
6. **Truy nguồn số liệu.** Tiêu chí "mọi con số truy được nguồn" áp cho số đo và trạng thái test. Phép tính tải ở M1 và tham số trong ADR là số thiết kế; phải khớp mã hoặc khớp phép tính hiện trong báo cáo, nhưng không cần file kết quả.
7. **Số hiệu ADR.** ADR-001 đến ADR-009 của GoFood trùng số với ADR trong `docs/ADR/` của repo (004, 008, 009) nhưng khác nội dung. Báo cáo giữ số hiệu riêng của SAD và thêm một bảng đối chiếu với ADR trong repo.

Để lại cho người làm (trong khuôn trên):
- Cách tạo 3.000 tài khoản tài xế: nới generator hoặc thêm seed riêng, miễn đúng ràng buộc ở mục 3.
- Bao nhiêu trong 3.000 tài xế mở WebSocket để nhận lời mời ở E2 và E3. Ví dụ cả 3.000 tài xế gửi ping, nhưng chỉ khoảng 600 nghe và nhận lời mời. Cách chia phải ghi rõ trong báo cáo.
- E2 dùng đơn xe ôm, đơn đồ ăn hay cả hai. Gợi ý: chủ yếu xe ôm tiền mặt từ khách bot (đi thẳng vào SEARCHING_DRIVER), thêm một phần đơn đồ ăn đi qua quán nhận.
- Công cụ phát tải (Node thuần, `undici`, `ws`...) và cách tính phân vị.

### 6.4 Sơ đồ và biểu đồ

- Tái dùng `gofood-se403-v2fix/scripts/render_diagrams.py` (Pillow, bảng màu navy `1E3A5F`, teal `0D9488`, cam `EA580C`). Chép sang `docs/se403/build/` rồi sửa cho đúng kiến trúc đã gộp.
- Danh sách hình:
  - C4 L1 Context.
  - C4 L2 Container: web :8080, gateway :3000, identity, restaurant, order, inventory, payment, chat-review, location :3007, dispatch-1 và dispatch-2 :3008, realtime-gateway :3009, driver-bot, Postgres, Redis, RabbitMQ, Prometheus và Grafana.
  - C4 L3 dispatch-service: consumer, bộ quét hạn thuê, matcher, lời mời, tăng giá, quét đơn kẹt, API admin.
  - Deployment: một máy, Docker Compose, 21 container, kèm hướng lên production.
  - Sequence: ghép đơn có fencing token và lời mời 15 s.
  - Sequence: GPS tới realtime và kết nối lại.
  - State machine 7 trạng thái.
  - Utility tree.
- Biểu đồ (vẽ từ `results.json` mới):
  - Ping/giây theo thời gian.
  - Phân bố độ trễ bản đồ.
  - Phân bố thời gian ghép đơn.
  - Hệ số tăng giá theo thời gian.
  - Dòng thời gian failover.
  - CPU theo container.
- Mọi nhãn cổng, tên dịch vụ và tham số trên hình phải khớp mã: hạn thuê 2 s, quét 500 ms, lời mời 15 s, bán kính 2, 5 và 8 km, hết hạn tìm 120 s.

### 6.5 Báo cáo (.docx)

Giữ khung theo mốc M0 đến M5, vì giảng viên chấm theo mốc. Nội dung viết lại quanh một hệ thống.

| Phần | Nội dung | So với bản cũ |
|---|---|---|
| Front matter | Bìa, nhóm, mục lục, ma trận đối chiếu với yêu cầu đề bài | Viết lại |
| §0 Kickoff | Vai trò nhóm, tóm tắt bài toán, giả định ASM, **cấu trúc repo FoodieGo** (`apps/*`, `packages/*`, `infrastructure/`, `tests/`) | §0.4 viết lại hoàn toàn. Còn lại cập nhật |
| §1 M1 Drivers | BG-01..05, stakeholder, UC, ràng buộc, phép tính tải, QA-01..08 (6 phần), utility tree | Giữ phần lớn. Sửa các chỗ lệch với hệ thống thật: tiền mặt là luồng chính, lời mời 15 s, Node 20 |
| §2 M2 Design | Chọn style, tactic theo ASR, so sánh công nghệ, state machine, các view C4 L1, L2, L3, deployment và sequence, bảng **mã ↔ kiến trúc** (đường dẫn `apps/...`) | Viết lại phần view, sơ đồ và bảng mã. Tham số theo mã thật |
| §3 ADR | ADR-001..009 của GoFood, cập nhật theo cách đã hiện thực. ADR-005 giữ làm "đã thay bằng ADR-008". Dẫn chiếu `docs/ADR/010-live-location-dispatch.md` | Cập nhật "Decision" và "Consequences" cho khớp mã |
| §4 M3 ATAM | Sensitivity và trade-off, 3 phân tích, sổ rủi ro, **R1–R10 theo trạng thái thật** trong `v2-integration-status.md`, peer review, tiến hóa v1 → v2 | Cập nhật bằng chứng. R7 và R10 ghi đúng "chỉ trên thiết kế" |
| §5 M4 Prototype & QA | Hệ thống chạy thế nào (compose, `demo:reset`), lệnh chạy lại, kết quả các bộ test (unit, API 125, thử sự cố 8, Playwright 13, 11 luồng có video), **E1–E5 mới** kèm biểu đồ, lỗi tìm thấy khi chạy thật, hạn chế còn lại | Viết lại hoàn toàn |
| §6 M5 Lessons | Bài học khi gộp bản mẫu vào hệ thống thật, lỗi tìm thấy nhờ test, "nếu làm lại", kế hoạch thuyết trình | Viết lại |
| Phụ lục | A: nhật ký dùng AI, thêm các mục của đợt gộp. B: bộ câu hỏi vấn đáp, cập nhật câu trả lời theo hệ thống thật. C: đóng góp thành viên. D: checklist nộp bài | Cập nhật |

Sinh file:
- Tái dùng `gofood-se403-v2fix/scripts/build_docx.py` (python-docx, khổ A4 xen trang ngang cho bảng rộng, bảng màu như trên). Chép sang `docs/se403/build/`, đổi nguồn sang `docs/se403/report/*.md`, giữ cách định dạng hiện có.
- Chạy xong thì cập nhật mục lục bằng Word (COM).

### 6.6 Slide (.pptx)

- Sinh bằng `pptxgenjs`, khổ 16:9, theo hướng dẫn của skill pptx: có theme, layout, section, và ghi chú người nói trong notes.
- Giữ nhận diện của deck hiện tại, mã màu lấy từ `ppt/theme/theme1.xml` của deck cũ:
  - Slide bìa và slide cảm ơn nền navy `13233A`, chữ `F6F4EF`, chấm cam `E8710A`.
  - Slide nội dung nền trắng ngà `F6F4EF`. Thẻ nền `FCFCFA`, viền `D3DAE2`, bo góc.
  - Nhãn mục in hoa màu cam đậm `A64D00`. Tiêu đề navy `13233A`. Chữ thân `44505F`, chữ phụ `6B7785`.
  - Theme cũ khai báo font Be Vietnam Pro và Inter, nhưng máy không cài nên PowerPoint đang hiển thị bằng font thay thế. (Quyết định của Claude) Deck mới dùng Arial cho cả tiêu đề lẫn thân, để hiển thị giống nhau trên mọi máy.
- (Quyết định của Claude) Bỏ các sọc cam dọc ở mép thẻ (như slide 12 cũ). Thay bằng nền thẻ nhạt hoặc icon, theo hướng dẫn thiết kế của skill.
- Khung khoảng 24 slide chính cộng phụ lục, cho 20 phút:

| # | Slide | Người nói |
|---|---|---|
| 1 | Bìa: FoodieGo, giao đồ ăn và xe ôm thời gian thực ở Đà Nẵng và Huế | Chinh |
| 2 | Nhóm và vai trò | Chinh |
| 3–5 | Bài toán: một đơn, bốn bên; v1 có gì và v2 thêm gì; bốn cái khó | Chinh |
| 6–9 | Drivers: mục tiêu và xung đột, use case, QA bằng số, ràng buộc | Chinh |
| 10 | Style: giữ lõi, thêm làn nhanh (so sánh 3 phương án) | Đức |
| 11–12 | Context và container (một hệ thống, đánh dấu phần mới) | Đức |
| 13 | Thông điệp: RabbitMQ cho giao dịch, Redis cho chuyển động | Đức |
| 14 | Ghép đơn: lời mời 15 s, fencing token, hạn thuê 2 s, bán kính mở rộng | Đức |
| 15 | Mất sóng 45 s và gửi bù | Đức |
| 16 | Vòng đời đơn: 7 trạng thái, tiền mặt, xe ôm, đơn kẹt | Đức |
| 17 | Triển khai: một compose, 2 dispatch, Prometheus và Grafana; thêm Huế bằng cấu hình | Đức |
| 18–19 | Rủi ro v1 (R1–R10) và cách hệ thống gộp xử lý, ghi đúng trạng thái thật | Đức |
| 20–21 | Demo: ảnh màn hình thật của 11 luồng (khách, tài xế, admin, Grafana) | Huy |
| 22 | Kết quả đo E1–E5 trên stack Docker (bảng mục tiêu, số đo, Đạt hay Không đạt) | Huy |
| 23 | Bài học: lỗi tìm thấy khi chạy thật, "nếu làm lại", cách dùng AI | Huy |
| 24 | Q&A | Cả nhóm |
| A1–A7 | Phụ lục: utility tree, bên trong dispatch-service, biểu đồ đo, mã ↔ kiến trúc, ma trận phân quyền, toàn bộ màn hình | |

- Ghi chú người nói: tiếng Anh, giọng nói, có tên người nói, giữ cách chia người nói như deck cũ.
- Ảnh demo:
  - (Quyết định của Claude) Khi stack đã chạy để đo, chạy lại `tests/e2e/evidence` trên máy để chụp ảnh có nền bản đồ. Ảnh trong `docs/e2e-evidence/2026-12-09/` bị xám vì sandbox chặn tile.
  - Nếu chụp lại không được thì dùng ảnh cũ và ghi chú lý do bản đồ xám.

### 6.7 Kiểm tra

- **Số liệu:** một script lấy mọi con số trên slide và trong báo cáo (phần M4 và phần kết quả), rồi đối chiếu với `results.json`, `v2-integration-status.md` và `e2e-evidence/README.md`. Số nào không có nguồn thì phải sửa.
- **Slide:**
  - Xuất PNG từng slide qua PowerPoint COM, rồi một subagent soát ảnh tìm chữ tràn, chồng hình, lệch lề.
  - Chạy `validate.py` của skill pptx (cần cài `python-pptx`, `defusedxml`, `lxml`).
- **Báo cáo:**
  - Mở bằng Word (COM), cập nhật mục lục, xuất PDF để soát.
  - Kiểm đủ yêu cầu đề bài: ≥ 6 QA scenario, utility tree, C4 L1, L2, L3, deployment, ≥ 5 ADR, ATAM ≥ 3 scenario, bằng chứng đo ≥ 2 QA, đánh giá đóng góp, phụ lục AI.
- **Review:** subagent Sonnet (medium) làm song song từng phần; một Sonnet (low) review tổng; Claude chính review lượt cuối.

## 7. Để lại cho người làm

- Cấu trúc file trong `tests/perf/` và `docs/se403/build/`.
- Chi tiết bố cục từng slide (cột, thẻ, icon), miễn đúng nội dung mục 6.6 và nhận diện ở trên.
- Cách tách nội dung Markdown thành nhiều file.
- Thời lượng chạy E1 (tối thiểu 5 phút) và số lần chạy khởi động trước khi đo.
- Chọn ảnh màn hình nào cho slide demo, trong số 11 luồng.
