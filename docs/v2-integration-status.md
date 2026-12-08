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

## Kết quả chạy thật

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
node tests/e2e/demo.mjs   # demo 4 cửa sổ
```

## Còn hạn chế

- Món do nhà hàng tự thêm chưa có dòng trong `inventory_stock` nên đơn đặt món đó thành `FAILED`. Chưa có trang hay API nhập thêm hàng, chỉ có `pnpm demo:reset` nạp lại 1.000 phần mỗi món.
- Với dữ liệu demo, thêm món mới bị trả 400 vì mã danh mục và mã nhà hàng không phải UUID hợp lệ.
- Bản đồ trực tiếp và tự ghép tài xế chỉ có ở bản mẫu GoFood. Trong FoodieGo, tài xế tự nhận đơn.
- Webhook ký đúng nhưng trỏ tới thanh toán không tồn tại vẫn nhận 200, và worker thử lại mỗi giây không có giới hạn.
