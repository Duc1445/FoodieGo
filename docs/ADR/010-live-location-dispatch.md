# ADR 010: Live location and dispatch

**Status:** Approved by Nguyễn Thế Huy 09/12/2026 via design spec
**Date:** 2026-12-09
**Spec:** `docs/superpowers/specs/2026-12-09-gofood-v2-live-merge-design.md` (mục 4, 6, 8c)

## Context
GoFood v2 cần điều phối tài xế theo thời gian thực: nhận vị trí GPS, ghép đơn có hạn giờ, giá tăng theo cung cầu, theo dõi trên bản đồ, cho cả đơn đồ ăn (FOOD) lẫn xe ôm (RIDE). FoodieGo hiện chỉ có luồng đơn hàng và saga.

## Decision
Chọn **ba dịch vụ riêng cộng gói `packages/geo`**:
- `location-service` (:3007): nhận GPS, giữ vị trí trong Redis GEO, ghi `driver_trail`.
- `dispatch-service` (:3008, chạy hai bản `dispatch-1`, `dispatch-2`): ghép đơn, lời mời 15 giây, khóa kèm số thứ tự (fencing token), thuê việc 2000 ms.
- `realtime-gateway` (:3009): WebSocket đẩy tin từ Redis pub/sub tới web.
- `packages/geo` (thành phố, đồ thị đường OSM, giá, tăng giá), `packages/realtime` (khóa Redis, kênh, JWT, token nội bộ).

Đã loại hai cách khác: một dịch vụ "live" nhiều chế độ (ranh giới mờ), và nhét vào order-service (GPS chạy chung tiến trình với tiền, tắt bộ ghép đơn là tắt đặt đơn).

Quy tắc:
- Order-service là nơi duy nhất ghi trạng thái đơn. Dịch vụ khác gọi API nội bộ với `x-internal-token`. Ghi có điều kiện theo `dispatch_fencing_token` để hai bản dispatch không gán đơn hai lần.
- Tìm theo bán kính bằng Redis GEO, không dùng PostGIS.
- Đơn kẹt: ASSIGNED quá 15 phút hoặc mất sóng quá 120 giây thì trả về SEARCHING_DRIVER. PICKED_UP quá 1 giờ thì gắn cờ `stuck`, admin xử lý tay.
- Tiền mặt là luồng chính. Khi giao xong, order-service phát `CashCollected`, payment-service ghi `payments`.
- Migration `020_v2_live_dispatch.sql` thêm cột thành phố, tọa độ, `service_type`, `driver_trail`, đánh giá tài xế (`target_type`, `driver_id`).

## Ranh giới dữ liệu (tuân theo ADR 0004)
- dispatch-service lấy thông tin đơn qua API nội bộ của order-service, không đọc bảng `orders`.
- `driver_trail` thuộc riêng location-service.
- Ghi nhận tiền mặt đi bằng sự kiện `CashCollected`, payment-service tự ghi bảng `payments`.
- driver-bot đọc danh sách tài khoản từ file sinh ra, đăng nhập qua API, không đọc bảng `users`.
- Redis là kho dùng chung cho trạng thái tạm thời, mọi khóa có tiền tố `gf:` và nằm trong `packages/realtime`.

## Consequences
- Thêm bốn container và nhiều chỗ nối, đổi lại tắt một bộ ghép đơn chỉ ảnh hưởng bộ đó.
- Sự kiện `OrderStatusChanged` có thêm `serviceType`, `driverId`, `dropoffLat`, `dropoffLng`.
