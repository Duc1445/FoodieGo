# Trạng thái tích hợp GoFood v2 vào FoodieGo

Nhánh `feat/v2-update`, cập nhật 08/12/2026.

## Luồng đơn hàng

`CREATED → SEARCHING_DRIVER → ASSIGNED → PICKED_UP → DELIVERED`, cùng hai trạng thái kết thúc khác là `CANCELLED` và `FAILED`.

- Đơn ở `CREATED` cho tới khi giữ được hàng, thanh toán xong và nhà hàng nhận đơn.
- Nhà hàng nhận đơn thì mới bắt đầu tìm tài xế. Lúc này hàng đã giữ được trừ hẳn khỏi kho.
- Khách chỉ hủy được trước khi nhà hàng nhận. Hủy sau đó nhận mã 409 `MERCHANT_ALREADY_ACCEPTED`.
- Đơn nằm ở `CREATED` quá 30 phút chuyển thành `FAILED`, kèm hoàn kho và hoàn tiền. Hàng được giữ 35 phút, lâu hơn hạn này.

## R1–R10

| Rủi ro | Trạng thái |
|---|---|
| R1: trạng thái RESERVED không tồn tại | Đã sửa và có test |
| R2: `CREATED → FAILED` bị cấm | Đã sửa và có test |
| R3: không ai phát `PaymentRequested` | Đã sửa và có test |
| R4: chưa xử lý `PaymentAuthorized` | Đã sửa và có test |
| R5: lệnh hoàn kho, hoàn tiền không có nơi nhận | Đã sửa và có test |
| R6: lệch tên sự kiện `InventoryReleased` | Đã sửa và có test |
| R7: dùng chung cơ sở dữ liệu | Mới tách schema `chat_review`. Phần còn lại chỉ có trên thiết kế |
| R8: gateway không kiểm JWT, CORS mở | Đã sửa và có test. Ở chế độ production, gateway và payment-service không khởi động với khóa mặc định. `docker-compose.yml` vẫn có mật khẩu mặc định cho môi trường dev |
| R9: lỗi đổi trạng thái bị nuốt | Đã sửa và có test |
| R10: TLS, sao lưu, cảnh báo, xóa dữ liệu sau 30 ngày | Chỉ có trên thiết kế |

## Kết quả chạy thật (live merge v2, 09/12/2026)

Chạy trên stack Docker Compose đầy đủ, bỏ sonarqube, sau `pnpm demo:reset`. Video, ảnh từng bước và trace của 11 luồng nằm ở `docs/e2e-evidence/2026-12-09/` (xem `README.md` ở đó).

| Bộ kiểm thử | Đạt |
|---|---|
| Unit (mọi gói và app) | order 134, dispatch 38, identity 35, inventory 22, food 19, payment 17 (cần `DATABASE_URL`), location 14, chat-review 11, geo 8, driver-bot 8, realtime-gateway 8, contracts 14, gateway 23, platform-sdk 7, web 47 (7 bài bỏ qua), restaurant 5, rabbit 5, shared-auth 5, realtime 5. Không bài nào lỗi |
| E2E API (`tests/e2e/api`) | 125/125. Lần chạy trọn bộ cuối còn 2 bài lỗi (11a, 12, sau đó đã sửa); các bài 09 đến 14 chạy lại sau sửa và đều đạt. Chưa có một lần chạy trọn bộ duy nhất sau sửa cuối |
| Thử sự cố (`tests/e2e/destructive`) | 8/8 |
| Playwright cũ (`tests/e2e/browser`) | 13/13 |
| Playwright bằng chứng (`tests/e2e/evidence`) | 11/11 luồng |

Lỗi sản phẩm tìm thấy và đã sửa khi chạy thật (mỗi lỗi có test):
- C1: bản đồ admin không nhận được `LocationUpdated` vì khung `batch` không được tách.
- I1: GPS của tài xế dừng sau khi nhận đơn (hook nằm ở trang Dashboard). Nay chạy ở `DriverLayout`.
- I2, I5: bot kẹt sau khi đơn bị xếp lại, bot đăng nhập lỗi bị tính là đang chạy. Nay có thử lại, giãn nhịp đăng nhập, và nâng giới hạn đăng nhập trong compose.
- I3, I4: dữ liệu seed không còn đơn dở dang, đã commit lại các file JSON; dispatch cho FAILED job không có thành phố.
- I6: `GET /delivery/order/:id` chỉ cho khách của đơn, tài xế của đơn và admin.
- CORS cho web cổng 80.
- Driver-status với id không phải UUID trả 500, nay trả 400.
- Tài xế vừa bật lại trực tuyến bị coi là "dịch chuyển tức thời" và ping đầu bị bỏ. Nay bật lại thì xóa mốc tốc độ.
- WebSocket: khách hoặc tài xế xin kênh thành phố nhận 4400 hoặc không bị từ chối. Nay 4403.
- Web: nhà hàng không thấy nút "Nhận đơn" cho đơn tiền mặt (`COD_PENDING`); khách không hủy được xe ôm; `data-testid="live-map"` không ra DOM vì `MapContainer` bỏ prop `data-*`.

Test sai đã sửa (không phải lỗi sản phẩm): tài xế còn BUSY vì test trước bỏ dở chuyến; hai lần dịch chuyển tức thời giữa các test; heartbeat dispatch còn sống 3 giây sau khi bị kill; `compose stop order-service` cũng dừng chat-review; test peak chờ quá ngắn so với thời gian hết hạn 120 giây của 150 đơn; test 14b ping nhảy 2 km trong vài mili giây; test 14c khách xin kênh thành phố.

Ghi chú môi trường chạy:
- Chạy trong sandbox đám mây không có quyền push GitHub (403 "Claude doesn't have GitHub access"), nên workflow `.github/workflows/e2e-evidence.yml` chưa được chạy trên Actions. Docker chạy được trong sandbox. Image build từ bản Dockerfile vá (proxy và CA) nên không dùng `apk`; mã nguồn giống hệt.
- Bản đồ không có nền tile và ảnh món vì sandbox chặn openstreetmap.org, picsum.photos, unsplash.com.
- Unit test của payment-service cần `DATABASE_URL`; location-service và geo đọc `config/cities.json`, file này bị `demo setEnabled` ghi khi chạy e2e, nên cần `git checkout config/cities.json` trước khi chạy unit.
- Chưa làm: Task 14 (VNPay) và các finding M1 đến M5, M7, M8 trong `docs/superpowers/plans/2026-12-09-branch-review.md` (chỉ M6 đã sửa).

## Kết quả chạy ngày 08/12/2026 (bản trước live merge)

Chạy ngày 08/12/2026 trên stack Docker Compose ở máy phát triển.

| Bộ kiểm thử | Đạt |
|---|---|
| API (`tests/e2e/api`) | 114/114 |
| Thử sự cố (`tests/e2e/destructive`) | 7/7 |
| Trình duyệt (Playwright, Chrome) | 12/12 |
| Unit (13 gói) | 253/253 |

- Unit test theo gói: order 94, identity 31, inventory 22, web 20, food 19 (dịch vụ này chưa triển khai), payment 14, gateway 13, contracts 10, chat-review 8, platform-sdk 7, restaurant 5, rabbit 5, shared-auth 5. Web còn 7 bài đang bỏ qua (`skip`).
- Unit test của payment-service cần `DATABASE_URL` và `RABBITMQ_URL` trỏ tới stack đang chạy. Dùng giá trị mặc định trong mã thì 5 bài báo lỗi đăng nhập cơ sở dữ liệu.
- Đã thử tình huống bật lại máy một lần: RabbitMQ lên sau order, inventory và payment 15 giây. Các dịch vụ tự nối lại, hàng đợi về 0 và không dịch vụ nào phải khởi động lại.

## Chạy lại

```bash
docker compose up -d --build
node --test --test-concurrency=1 tests/e2e/api/*.test.mjs
node --test --test-concurrency=1 tests/e2e/destructive/*.test.mjs
PW_CHANNEL=chrome pnpm --filter web exec playwright test -c ../../tests/e2e/playwright.config.ts
pnpm --filter web exec playwright test -c ../../tests/e2e/playwright.evidence.config.ts   # 11 luồng có video, ảnh, trace
node tests/e2e/demo.mjs   # demo 4 cửa sổ
```

## Còn hạn chế

- Món do nhà hàng tự thêm chưa có dòng trong `inventory_stock` nên đơn đặt món đó thành `FAILED`. Chưa có trang hay API nhập thêm hàng, chỉ có `pnpm demo:reset` nạp lại 1.000 phần mỗi món.
- Với dữ liệu demo, thêm món mới bị trả 400 vì mã danh mục và mã nhà hàng không phải UUID hợp lệ.
- Webhook ký đúng nhưng trỏ tới thanh toán không tồn tại vẫn nhận 200, và worker thử lại mỗi giây không có giới hạn.
