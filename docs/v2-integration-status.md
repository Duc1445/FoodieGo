# Trạng thái tích hợp GoFood v2 vào FoodieGo

Nhánh `feat/v2-update`, cập nhật 08/12/2026.

## Luồng đơn hàng

`CREATED → SEARCHING_DRIVER → ASSIGNED → PICKED_UP → DELIVERED`, cùng hai trạng thái kết thúc khác là `CANCELLED` và `FAILED`.

- Đơn ở `CREATED` cho tới khi giữ được hàng, thanh toán xong và nhà hàng nhận đơn.
- Nhà hàng nhận đơn thì mới bắt đầu tìm tài xế.
- Khách chỉ hủy được trước khi nhà hàng nhận. Hủy sau đó nhận mã 409 `MERCHANT_ALREADY_ACCEPTED`.
- Đơn nằm ở `CREATED` quá 30 phút chuyển thành `FAILED`, kèm hoàn kho và hoàn tiền.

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
| R8: gateway không kiểm JWT, CORS mở | Đã sửa và có test. `docker-compose.yml` vẫn có mật khẩu mặc định cho môi trường dev |
| R9: lỗi đổi trạng thái bị nuốt | Đã sửa và có test |
| R10: TLS, sao lưu, cảnh báo, xóa dữ liệu sau 30 ngày | Chỉ có trên thiết kế |

## Kết quả chạy thật

Chạy ngày 08/12/2026 trên stack Docker Compose ở máy phát triển.

| Bộ kiểm thử | Đạt |
|---|---|
| API (`tests/e2e/api`) | 112/112 |
| Thử sự cố (`tests/e2e/destructive`) | 7/7 |
| Trình duyệt (Playwright, Chrome) | 12/12 |
| Unit order-service | 93/93 |
| Unit gateway | 13/13 |
| Unit payment-service | 11/11 |
| Unit chat-review-service | 8/8 |
| Unit packages/rabbit | 5/5 |

- Unit test của payment-service cần `DATABASE_URL` và `RABBITMQ_URL` trỏ tới stack đang chạy. Dùng giá trị mặc định trong mã thì 5 bài báo lỗi đăng nhập cơ sở dữ liệu.
- Đã thử tình huống bật lại máy một lần: RabbitMQ lên sau order, inventory và payment 15 giây. Các dịch vụ tự nối lại, hàng đợi về 0 và không dịch vụ nào phải khởi động lại.

## Chạy lại

```bash
docker compose up -d --build
node --test --test-concurrency=1 tests/e2e/api/*.test.mjs
node --test --test-concurrency=1 tests/e2e/destructive/*.test.mjs
PW_CHANNEL=chrome pnpm --filter web exec playwright test -c ../../tests/e2e/playwright.config.ts
node tests/e2e/demo.mjs   # demo 4 cửa sổ
```

## Còn hạn chế

- Bản đồ trực tiếp và tự ghép tài xế chỉ có ở bản mẫu GoFood. Trong FoodieGo, tài xế tự nhận đơn.
- Webhook ký đúng nhưng trỏ tới thanh toán không tồn tại vẫn nhận 200, và worker thử lại mỗi giây không có giới hạn.
