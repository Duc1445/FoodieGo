# Thiết kế: gộp GoFood v2 (thời gian thực) vào FoodieGo

Ngày 09/12/2026. Nhánh gốc `feat/v2-update`. Người duyệt: Nguyễn Thế Huy.

## 1. Mục đích

FoodieGo (v1) đã có saga đặt đơn, JWT ở gateway, chat và máy 7 trạng thái. Phần "GoFood v2" mà slide và báo cáo SE403 mô tả thì chỉ chạy trong bản mẫu `gofood-se403-v2fix`, nơi mọi dữ liệu nằm trong bộ nhớ và tài xế là chấm giả đi ngẫu nhiên. Phần này gồm bản đồ tài xế trực tiếp, tự ghép tài xế, xe ôm, tăng giá, thêm Huế, mất sóng và failover bộ ghép đơn.

Mục tiêu là **một bản FoodieGo duy nhất** demo được toàn bộ những gì slide hứa, chạy trên hạ tầng thật: Postgres, Redis, RabbitMQ. Dữ liệu ban đầu là dữ liệu mẫu nạp vào hạ tầng thật. Sau buổi demo không phải gỡ hay viết lại gì, chỉ cần thay dữ liệu mẫu bằng người dùng thật.

Thành công nghĩa là chạy `docker compose up` rồi `pnpm demo:reset`, sau đó demo được trên trình duyệt các bước sau:
1. Khách ở Đà Nẵng đặt đồ ăn, trả tiền mặt. Quán nhận đơn. Hệ thống tự mời tài xế gần nhất. Tài xế nhận, lấy hàng, giao. Khách xem xe chạy trên bản đồ, cuối cùng chat và đánh giá.
2. Khách đặt xe ôm: chọn điểm đón và điểm đến, thấy giá theo km nhân hệ số tăng giá. Tài xế đón và trả khách.
3. Admin xem bản đồ trực tiếp với hàng trăm tài xế bot chạy đúng đường phố OSM, không bao giờ xuống biển.
4. Admin bấm nút: bắn 100 đơn thì thấy hệ số tăng giá lên. Tắt một bộ ghép đơn thì bộ còn lại nhận việc trong vòng 10 giây. Cho bot vào vùng mất sóng 45 giây, sau đó bot gửi bù vị trí. Bật Huế thì không phải sửa mã, và dữ liệu hai thành phố không lẫn nhau.

## 2. Mục tiêu, không làm, phản mục tiêu

**Mục tiêu:** đủ bốn nhóm tính năng, gồm tự ghép tài xế kèm bản đồ, xe ôm, tăng giá kèm Huế, mất sóng kèm failover. Tiền mặt là phương thức thanh toán chính và phải đi đúng nghĩa. Mỗi nhóm tính năng có test API chạy trên stack thật.

**Không làm trong đợt này:**
- Cổng thanh toán thẻ và ví thật. Thẻ và ví giữ cổng giả lập hiện có, làm sau.
- Tách cơ sở dữ liệu theo dịch vụ (R7). Phần này giữ trên thiết kế.
- TLS, sao lưu, cảnh báo (R10). Riêng việc xóa dữ liệu vị trí sau 30 ngày thì làm trong đợt này.
- App di động. Tài xế dùng trình duyệt, nhưng vẫn gửi GPS thật.
- Tự động mở rộng Kafka hoặc chia Redis theo thành phố.

**Phản mục tiêu.** Kết quả bị coi là thất bại, dù vẫn "chạy được", nếu xảy ra một trong các điều sau:
- Dữ liệu chỉ nằm trong bộ nhớ tiến trình, hoặc có dữ liệu giả không đi qua API và cơ sở dữ liệu thật.
- Bot đi xuyên nhà, chạy ra biển hoặc dịch chuyển tức thời.
- Một đơn được giao cho hai tài xế. Một tài xế nhận hai đơn cùng lúc.
- Đơn kẹt mãi không có trạng thái kết thúc.
- Đơn tiền mặt bị phát lệnh hoàn tiền, hoặc đi qua cổng thanh toán.
- Luồng đặt đơn v1 cũ bị hỏng (114 test API hiện có bị đỏ), trừ những test mã hóa luồng tài xế tự nhận đơn. Những test đó được viết lại cho luồng mời nhận.
- Commit chứa dòng `Co-Authored-By` hoặc nhắc tới AI.

## 3. Ràng buộc

- Monorepo pnpm. Backend viết ESM `.js` (`"type":"module"`). Riêng web và `chat-review-service` viết TypeScript. Dịch vụ mới viết ESM `.js`.
- Mọi thay đổi bảng đi bằng migration mới, từ `020_…` trở đi, trong `infrastructure/postgres/migrations/`. Không sửa migration cũ. `pnpm demo:reset` phải chạy được.
- Sự kiện RabbitMQ mới phải đăng ký đủ ba chỗ: `packages/rabbit/src/registry/event.registry.js`, `packages/contracts/index.js`, và schema v1 trong `packages/contracts/events/v1/`. Schema là strict, `additionalProperties:false`.
- Order-service là **nơi duy nhất ghi trạng thái đơn**. Dịch vụ khác muốn đổi trạng thái phải gọi API nội bộ của nó, kèm header `x-internal-token`.
- Vai trò: JWT và cơ sở dữ liệu dùng chữ thường, platform-sdk chuẩn hóa về chữ hoa. Vai trò mới là `dispatcher`, phải thêm vào `order.service.js:15`.
- Redis 7 có mật khẩu (`redis://:redis123@redis:6379`). Client dùng `ioredis` ^5, không dùng client RESP tự viết của bản mẫu.
- Postgres 15 alpine, **không có PostGIS**. Tìm theo bán kính làm bằng Redis GEO. Truy vấn khoảng cách trong SQL dùng haversine, như `restaurant.repository.js:22` đang làm.
- Bản đồ nền lấy ô OSM online (máy demo có internet). Đồ thị đường để tính quãng đường và cho bot chạy thì lưu offline trong kho mã.
- Tên `dispatcher.worker.js` trong order-service là bộ đẩy outbox, không liên quan. Dịch vụ mới tên là `dispatch-service`.
- Không commit vào nhánh `real`, không push. Commit theo từng bước trên `feat/v2-update`.

## 4. Các cách đã cân nhắc

| Cách | Lợi | Hại |
|---|---|---|
| **1. Ba dịch vụ riêng + gói `packages/geo` (ĐÃ CHỌN)** | Khớp slide 12 và 14. Tắt một bộ ghép đơn chỉ ảnh hưởng bộ đó. Subagent làm song song được | Thêm 4 container và nhiều chỗ nối |
| 2. Một dịch vụ "live" chạy ở ba chế độ `ROLE=…` | Ít mã trùng, một Dockerfile | Ranh giới mờ, khó giải thích, subagent dễ đụng nhau |
| 3. Nhét hết vào order-service | Ít chỗ nối nhất | GPS chạy chung tiến trình với tiền, tắt bộ ghép đơn là tắt đặt đơn, phá luận điểm "hai làn" của slide 10 |

Người dùng chọn cách 1.

## 5. Các quyết định người dùng đã chốt

1. **Gốc** là FoodieGo `feat/v2-update`. Từ bản mẫu chỉ lấy logic, không lấy kho dữ liệu trong bộ nhớ, client RESP hay trang HTML.
2. **Dữ liệu:** dữ liệu mẫu nạp vào Postgres và Redis thật. Tài xế bot là tài khoản thật trong `users`, đăng nhập và gửi GPS qua đúng API mà app tài xế dùng. Có thể thêm tài xế thật dùng GPS trình duyệt.
3. **Bot đi theo mạng đường OSM thật** của Đà Nẵng và Huế, không bao giờ xuống biển.
4. **Thanh toán:** tiền mặt (COD) là luồng chính. Thẻ và ví giữ cổng giả lập, làm sau.
5. **Nhận đơn kiểu mời có hạn giờ:** mỗi lần mời một tài xế, tài xế có 15 giây để Nhận hoặc Từ chối.
6. **Giá:** giá mở cửa cho 2 km đầu, mỗi km sau 5.000đ, nhân hệ số tăng giá. Áp dụng cho cả xe ôm lẫn phí giao đồ ăn. Quãng đường tính theo đường OSM, giá chốt lúc đặt.
7. **Điều khiển demo:** nút trên trang admin, chỉ hiện khi `DEMO_MODE=true`.
8. **Màn hình:** như mục 7. Trang "Đơn chờ" kiểu tài xế tự nhận bị bỏ.
9. **Cách làm:** subagent Sonnet (medium) làm song song, một Sonnet (low) review tổng, Claude chính review và sửa lượt cuối.

## 6. Kiến trúc

```
web (React, :8080) ──HTTP──► gateway :3000 ──► identity/restaurant/order/inventory/payment/chat (giữ nguyên)
      │                                     ├─► location-service :3007   (/api/v1/location*)
      │                                     └─► dispatch-service :3008   (/api/v1/dispatch*, /api/v1/admin/live*)
      └──WebSocket──► realtime-gateway :3009 (ws://localhost:3009/ws?token=…)

driver-bot (container) ──HTTP qua gateway (đăng nhập, gửi GPS, nhận/từ chối, chuyển trạng thái)
                       └─WS qua realtime-gateway (nhận lời mời)

dispatch-1, dispatch-2 (cùng image dispatch-service; chỉ dispatch-1 mở cổng host 3008, gateway gọi qua tên dịch vụ `dispatch` cân tải cả hai)
Redis: GEO, trạng thái tài xế, khóa + số thứ tự, hàng đợi điều phối, lời mời, pub/sub realtime
RabbitMQ: OrderStatusChanged (order-service → dispatch-service), sự kiện saga như cũ
Postgres: đơn, đơn xe ôm, tọa độ, vết đường đi (driver_trail), tài khoản bot
```

### 6.1 `packages/geo` (thư viện dùng chung, ESM, không I/O mạng)
- `cities.js`: đọc `config/cities.json` (bind-mount vào mọi dịch vụ live), có `reloadIfChanged()` theo mtime, kiểm điểm nằm trong bbox, lấy thành phố theo điểm. Trường của mỗi thành phố: `id, name, enabled, bbox, center, baseFareVnd, baseKm (2), perKmVnd (5000), surgeThresholdRatio (1.5), surgeMax (2.5), searchRadiiKm [2,5,8], offerTimeoutSec (15), searchTimeoutSec (120)`.
- `roads.js`: nạp đồ thị đường `data/roads-<city>.json.gz`, tìm nút gần nhất (lưới ô), tìm đường A* trả về polyline và số mét.
- `pricing.js`: `quote({cityId, distanceM, surge})` trả về `fare = round((base + max(0, km - baseKm) * perKm) * surge, 1000)`.
- `surge.js`: chép công thức của bản mẫu: `ratio = (searching+1)/max(available,1)`, `multiplier = clamp(1 + (ratio - threshold) * 0.5, 1.25, surgeMax)` khi ratio vượt ngưỡng, ngược lại 1,0.
- `haversine.js`.
- Có unit test (`node --test`) cho toàn bộ phần trên.

### 6.2 Dữ liệu đường OSM
- Script `scripts/osm/fetch-roads.mjs` chạy **một lần** với Overpass API để lấy các đường xe máy đi được (`highway` thuộc primary, secondary, tertiary, residential, unclassified, living_street, service, trunk; loại footway, path, steps, motorway) trong bbox Đà Nẵng và Huế.
- Script giữ thành phần liên thông lớn nhất, chuẩn hóa thành `{nodes:[[lat,lng]…], edges:[[a,b,meters]…]}`, nén gzip, rồi commit vào `packages/geo/data/`.
- Mọi điểm bot đi qua và mọi tọa độ trong dữ liệu mẫu đều phải nằm trên nút của đồ thị này. Đó là cách bảo đảm không xuống biển. Có test kiểm tra.

### 6.3 Migration `020_v2_live_dispatch.sql`
- `restaurants`: thêm `city_id VARCHAR(32)`. Backfill `danang` cho dữ liệu cũ.
- `addresses`: thêm `latitude`, `longitude`, `city_id`.
- `orders`:
  - Thêm `service_type VARCHAR(8) NOT NULL DEFAULT 'FOOD'`, CHECK thuộc FOOD hoặc RIDE.
  - Thêm `city_id`, `pickup_lat`, `pickup_lng`, `dropoff_lat`, `dropoff_lng`, `distance_m INT`, `surge_multiplier NUMERIC(3,2) DEFAULT 1.00`, `driver_id UUID NULL`, `dispatch_fencing_token BIGINT NOT NULL DEFAULT 0`.
  - `restaurant_id` bỏ NOT NULL. Thêm CHECK: FOOD phải có `restaurant_id`, RIDE phải có tọa độ điểm đón và điểm đến.
- `users`: thêm `is_simulated BOOLEAN NOT NULL DEFAULT false`, đánh dấu tài khoản bot để sau này xóa một lệnh.
- Bảng mới `driver_trail(id BIGSERIAL, driver_id UUID, order_id UUID NULL, city_id, lat, lng, recorded_at TIMESTAMPTZ)`, có index trên `(recorded_at)` và `(order_id)`.
- `delivery`: giữ bảng. Dòng `delivery` tạo lúc ASSIGNED, kèm `driver_id` và `status='accepted'`. Bỏ cách tạo dòng 'waiting' ở `reconcile`.

### 6.4 location-service :3007
- `POST /api/v1/location/ping`, dành cho vai trò driver. Body `{lat, lng, heading?, speedKmh?, recordedAtMs}`. Cũng nhận `{pings:[…]}` cho lô gửi bù.
- Kiểm tra mỗi ping:
  - thành phố đang bật và điểm nằm trong bbox;
  - tốc độ suy ra từ ping trước không quá 120 km/h, quá thì bỏ;
  - giữ bản mới nhất: ping cũ hơn vị trí hiện tại vẫn được ghi vào vết đường đi, nhưng không đè vị trí.
- Ghi vào Redis:
  - `GEOADD gf:geo:<city>`;
  - `HSET gf:drv:<id> {lat,lng,cityId,ts,status}`, trong đó `status` **không lấy từ client**. Trạng thái rảnh hay bận do dispatch-service đặt. Đây là chỗ sửa lỗi bot đè trạng thái BUSY của bản mẫu.
  - `PUBLISH gf:rt:<city>` gửi `LocationUpdated`.
- Đi qua gateway. Bỏ giới hạn theo IP cho `/api/v1/location*`, thay bằng giới hạn theo người dùng: tối đa 2 ping mỗi giây, lô gửi bù tối đa 200 điểm.
- `POST /api/v1/location/online` và `/offline` là công tắc trực tuyến. Khi bật, đặt AVAILABLE nếu tài xế không đang chạy chuyến.
- Vết đường đi: khi tài xế đang chạy chuyến, cứ 15 giây ghi một điểm vào `driver_trail`. Mỗi ngày có job xóa các điểm cũ hơn 30 ngày.
- Tài xế được coi là "có mặt" nếu ping cuối trong vòng 30 giây. Bộ ghép đơn lọc bỏ tài xế không có mặt.

### 6.5 dispatch-service :3008 (chạy 2 bản: `dispatch-1`, `dispatch-2`)
- **Vào việc:** consumer RabbitMQ nghe `OrderStatusChanged` với `to=SEARCHING_DRIVER`, rồi `ZADD gf:dispatch:pending <now> <orderId>` kèm `HSET gf:job:<orderId> {cityId,pickup,…,startedAt,declined:[]}`.
  - Cả hai bản cùng nghe một queue: mỗi tin chỉ đến một bản, và thao tác ghi vào Redis là idempotent.
  - Khi khởi động, đối chiếu lại với Postgres (các đơn đang ở SEARCHING_DRIVER) để không sót đơn.
- **Lấy việc có hạn thuê:** một script Lua lấy các job tới hạn, gán `lease=<instance>,leaseUntil=now+2000`. Một bộ quét mỗi 500 ms trả về hàng đợi các job hết hạn thuê. Bản nào chết thì job của nó được bản kia nhận trong khoảng 2 đến 3 giây, đạt mục tiêu dưới 10 giây.
- **Tìm tài xế:**
  - Thời gian mở rộng: 0 đến 40 giây tìm trong 2 km, 40 đến 80 giây trong 5 km, 80 đến 120 giây trong 8 km.
  - `GEOSEARCH`, lọc các tài xế AVAILABLE, có mặt, cùng thành phố, chưa từ chối đơn này.
  - Khóa tài xế bằng `SET gf:lock:drv:<id> <orderId> NX PX 20000`.
- **Khóa đơn và số thứ tự:** lấy `INCR gf:fencing` làm token, `SET gf:lock:order:<id> <token> PX 20000`. Mọi lần ghi xuống order-service đều kèm token. Order-service chỉ ghi khi `token > orders.dispatch_fencing_token`, bằng một câu UPDATE có điều kiện, nên token cũ bị từ chối ngay ở tầng lưu trữ.
- **Lời mời:**
  - `HSET gf:offer:<orderId> {driverId, expiresAt, token}`, rồi `PUBLISH gf:rt:driver:<driverId>` gửi `DispatchOffer`.
  - Tài xế bấm Nhận qua `POST /api/v1/dispatch/offers/:orderId/accept`. Dispatch-service kiểm lời mời còn hạn và đúng tài xế, gọi order-service nội bộ `POST /internal/orders/:id/assign {driverId, fencingToken}`, đặt tài xế BUSY, rồi xóa lời mời.
  - Bấm Từ chối, hoặc hết 15 giây: ghi tài xế vào `declined`, mở khóa tài xế, đưa job về hàng đợi.
- **Hết 120 giây:** gọi `POST /internal/orders/:id/fail {reason:'NO_DRIVER', fencingToken}`. Order-service chuyển đơn sang FAILED và phát lệnh bù: trả kho với đơn FOOD, hoàn tiền chỉ khi không phải tiền mặt.
- **Tài xế trả đơn:** chuyển ASSIGNED về SEARCHING_DRIVER qua order-service, rồi job vào lại hàng đợi. Sửa lỗ hổng của bản mẫu, nơi không ai đưa đơn vào lại.
- **Tăng giá:** cứ 3 giây, mỗi thành phố tính `searching` (số job trong hàng đợi) và `available`, `SET gf:surge:<city>`, rồi publish `SurgeUpdated` cả khi giảm về 1,0. Order-service đọc `gf:surge:<city>` lúc báo giá và lúc đặt.
- **Mất sóng:**
  - Tài xế đang có chuyến mà mất ping hơn 10 giây thì hiện "mất sóng" trên bản đồ.
  - Ở trạng thái PICKED_UP, chuyến được giữ thêm 120 giây. Quá 120 giây thì phát `DriverConnectionLost` cho admin và khách, đơn giữ nguyên trạng thái.
  - Ở trạng thái ASSIGNED mà mất ping quá 120 giây thì trả đơn về SEARCHING_DRIVER và tìm tài xế khác.
  - Khi có mạng lại, lô gửi bù đi vào vết đường đi.
- **Metrics:** `/metrics` đếm lỗi worker, reclaim, timeout, cùng số offer đã gửi, nhận, từ chối, hết hạn (R9). `/health` trả về id của bản đang chạy.
- **API admin** (vai trò admin):
  - `GET /api/v1/admin/live/snapshot?city=` trả về tài xế, đơn đang tìm, hệ số tăng giá, nhịp tim của từng bản dispatch.
  - Khi `DEMO_MODE=true`, có thêm:
    - `POST …/demo/kill-dispatcher {instance}`: bản được chọn tự `process.exit(137)`. Docker `restart: unless-stopped` dựng lại sau khoảng 15 giây.
    - `POST …/demo/dead-zone {count, seconds}`: gửi lệnh cho bot qua Redis pub/sub.
    - `POST …/demo/burst {city, count}`: bot khách thật đặt đơn xe ôm tiền mặt qua API.
    - `POST …/demo/city {id, enabled}`: ghi `cities.json`.
    - `POST …/demo/bots {city, count}`: đổi số bot.
- Mỗi bản gửi nhịp tim `SET gf:dispatch:hb:<instance> PX 3000`.

### 6.6 realtime-gateway :3009
- Dùng thư viện `ws`. Client kết nối `ws://host:3009/ws?token=<JWT>`, gateway kiểm JWT HS256 bằng cùng secret.
- Kênh theo vai trò:
  - **admin**: `gf:rt:<city>` cho cả thành phố, gồm vị trí, trạng thái đơn, tăng giá, nhịp tim dispatch. Gửi theo lô, tối đa 10 lần mỗi giây.
  - **driver**: `gf:rt:driver:<id>`, gồm lời mời và đổi trạng thái chuyến của mình.
  - **customer**: `gf:rt:order:<orderId>`, chỉ với đơn của chính khách, kiểm bằng cách gọi order-service nội bộ. Gồm vị trí tài xế của đơn và trạng thái đơn.
- Server ping mỗi 15 giây. Client tự kết nối lại với độ trễ tăng dần, không lặp vô hạn như lỗi của bản mẫu.
- Order-service publish `gf:rt:order:<id>` và `gf:rt:<city>` mỗi khi đổi trạng thái đơn, đồng thời với outbox.

### 6.7 order-service (sửa)
- **Tiền mặt:** nếu `payment_method` là cash hoặc cod thì `processInventoryReserved` **không** phát `PaymentRequested`, mà đặt `payment_status='COD_PENDING'`.
  - Khi hủy đơn tiền mặt, không phát `RefundPaymentCommand`.
  - Khi đơn DELIVERED, phát `CashCollected`. Payment-service ghi một dòng `payments` với method cash, status CAPTURED (xem 8c).
- **Xe ôm:**
  - `POST /api/v1/rides/quote {pickup, dropoff}` trả về quãng đường theo OSM, giá, hệ số tăng giá, thành phố. Hai điểm phải cùng một thành phố đang bật.
  - `POST /api/v1/rides {pickup, dropoff, quoteId?, paymentMethod:'cash'}` tạo đơn RIDE ở CREATED, rồi chuyển ngay sang SEARCHING_DRIVER với vai trò SYSTEM. Đơn RIDE không qua kho hay quán.
  - Khách được hủy xe ôm khi đơn đang ở SEARCHING_DRIVER hoặc ASSIGNED.
- **Đồ ăn:**
  - Checkout lưu `city_id` và tọa độ lấy hàng (quán) cùng tọa độ giao (địa chỉ).
  - Phí giao tính bằng `pricing.quote` theo quãng đường OSM nhân hệ số tăng giá, thay cho mức 15.000đ cố định.
  - Địa chỉ không có tọa độ thì trả 400 `ADDRESS_NEEDS_LOCATION`.
- **API nội bộ:** `/internal/orders/:id/assign`, `/fail`, `/requeue`, cộng `GET /internal/orders/:id/participants` cho realtime-gateway. Tất cả kiểm `x-internal-token` và token số thứ tự.
- Bỏ luồng tự nhận cũ (`GET /delivery?status=waiting`, `PATCH /:id/accept`). `PATCH /delivery/:id/status` vẫn giữ cho PICKED_UP và DELIVERED, chỉ tài xế được gán mới gọi được.

### 6.8 driver-bot (container riêng, `apps/driver-bot`)
- Đọc danh sách tài khoản bot từ `scripts/demo/data/v1/sim-accounts.json` (do generator sinh ra, khớp với các dòng `is_simulated=true` trong `users`), rồi **đăng nhập qua `/api/v1/auth/login`** như người thật.
- Mỗi bot:
  - Xuất phát ở một nút ngẫu nhiên của đồ thị đường, đi theo đường A* tới một nút ngẫu nhiên khác với tốc độ 20 đến 35 km/h.
  - Gửi ping mỗi 3 giây qua gateway.
  - Nhận lời mời qua WebSocket, chấp nhận khoảng 85% sau 2 đến 6 giây, số còn lại để hết giờ.
  - Khi có chuyến: đi tới điểm lấy hàng hoặc điểm đón, gọi PICKED_UP, đi tới điểm giao, gọi DELIVERED.
- Lệnh `dead-zone`: bot ngừng gửi trong N giây nhưng vẫn di chuyển và lưu ping vào hàng chờ. Hết N giây thì gửi bù cả lô.
- Bot khách cho lệnh `burst` là các tài khoản customer có `is_simulated=true`.
- Số bot mặc định: Đà Nẵng 300 (đổi được, tối đa 600), Huế 60.

### 6.9 Dữ liệu mẫu (`pnpm demo:reset`)
- Sửa `generate-realistic-data.js`, không sửa JSON. Generator sinh ra JSON từ đó.
- Quán Đà Nẵng có `city_id`, tọa độ được kéo về nút đường gần nhất. Thêm 4 quán ở Huế, có món và tồn kho.
- Địa chỉ khách có tọa độ thật trên đường.
- Thêm 360 tài khoản tài xế bot (`bot-dn-001…@sim.foodiego.vn`, `bot-hue-…`) và 50 khách bot, tất cả `is_simulated=true`, APPROVED, mật khẩu theo biến môi trường.
- Giữ `driver1-3@foodiego.com` là tài xế người thật dùng trình duyệt.
- `config/cities.json`: Đà Nẵng bật, Huế tắt.

### 6.10 Gateway (sửa)
- Thêm route `/api/v1/location*` tới location-service và `/api/v1/dispatch*` cùng `/api/v1/admin/live*` tới dispatch.
- `/api/v1/rides*` đi tới order-service.
- Đổi giới hạn tần suất như mục 6.4.

## 7. Màn hình (web)

- **Khách:**
  - Trang chủ có thẻ "Đặt xe": bản đồ chọn điểm đón và điểm đến, có tìm địa chỉ bằng Nominatim, báo giá, nút đặt, thanh toán tiền mặt.
  - Ô địa chỉ có chọn vị trí trên bản đồ và lưu tọa độ.
  - Checkout hiện phí giao theo km kèm dấu tăng giá.
  - Chi tiết đơn có bản đồ với xe đang chạy, nhận cập nhật qua WebSocket. Nếu WebSocket rớt thì quay về hỏi lại máy chủ mỗi 5 giây.
- **Tài xế:**
  - Công tắc trực tuyến bật GPS trình duyệt, gửi mỗi 3 giây, có hàng chờ ở client để gửi bù.
  - Cửa sổ lời mời có đếm ngược 15 giây.
  - Màn hình chuyến đang chạy có bản đồ, hai nút chuyển trạng thái (chữ trên nút đổi theo FOOD hay RIDE) và số tiền mặt cần thu.
  - Bỏ trang "Đơn chờ".
- **Admin:** trang "Bản đồ trực tiếp".
  - Chọn thành phố. Chấm xanh là tài xế rảnh, cam là bận, xám là mất sóng, đỏ là đơn đang tìm tài xế.
  - Thanh trên cùng: số tài xế, tin mỗi giây, độ trễ p95, hệ số tăng giá, tình trạng sống của dispatch-1 và dispatch-2.
  - Bảng "Điều khiển demo" khi `DEMO_MODE=true`.
- **Quán:** giữ nguyên.

## 8. Kiểm thử

- Unit test cho `packages/geo`, dispatch (khóa, token, lời mời, hết hạn thuê, mở rộng bán kính), location (bỏ ping cũ, kiểm tốc độ, giới hạn tần suất) và order-service (tiền mặt, xe ôm, API nội bộ, từ chối token cũ).
- Test API e2e mới trong `tests/e2e/api/`:
  - `09-cod-food-dispatch`: đơn đồ ăn tiền mặt đi hết tới DELIVERED, một tài xế người thật nhận lời mời.
  - `10-ride`: báo giá, đặt, giao xe ôm, hủy.
  - `11-surge-hue`: bắn đơn làm hệ số lên trên 1, bật Huế thì đơn Huế được ghép, không lẫn sang Đà Nẵng.
  - `12-offline-replay`: tài xế vào vùng mất sóng 45 giây, gửi bù, đơn vẫn sống.
  - `13-no-double-assign`: 100 đơn chạy song song không có tài xế nào nhận hai đơn.
- Trong `tests/e2e/destructive/`:
  - `03-dispatcher-failover`: kill dispatch-1 khi đang có 60 đơn, mọi đơn được xử lý tiếp trong 10 giây.
- Sửa helper `fixtures.mjs` và các test đang dùng luồng tự nhận.
- Toàn bộ 114 test API cũ phải xanh trở lại, trừ những test đã được viết lại.
- Một spec Playwright mới: khách đặt xe ôm, tài xế (người thật, chạy trên trình duyệt) nhận và giao.

## 8b. Bảo mật: lỗi của bản mẫu không được chép sang

Rà soát tự động đã tìm thấy ba lỗi sau trong `v2_update/src`:

1. **Mọi tài xế hoặc khách đều đổi được trạng thái đơn bất kỳ.** `/transition` của bản mẫu chỉ kiểm vai trò.
   Trong bản gộp:
   - Mọi lần đổi trạng thái đi qua order-service.
   - Tài xế chỉ đổi được đơn có `orders.driver_id` bằng `x-user-id`.
   - Khách chỉ hủy được đơn có `user_id` của chính mình.
   - Dispatch-service chỉ nhận lời gọi nội bộ có `x-internal-token`.
2. **`driverId` lấy từ client.** Bản mẫu lấy `driverId` của vị trí gửi bù từ body.
   Trong bản gộp:
   - `driverId` luôn lấy từ JWT (`x-user-id`), bỏ qua mọi `driverId` trong body.
   - Lô gửi bù gắn vào một chuyến chỉ khi người gửi là tài xế được gán chuyến đó.
3. **`/api/snapshot` và WebSocket không kiểm đăng nhập, CORS mở `*`.**
   Trong bản gộp:
   - Mọi kết nối WebSocket đều phải có JWT.
   - Chỉ admin xem được snapshot và kênh thành phố.
   - Snapshot chỉ trả các trường tối thiểu: id, vị trí, trạng thái tài xế, điểm lấy hàng, hệ số tăng giá. Không trả thông tin khách.
   - CORS dùng danh sách cho phép giống gateway.

Mỗi điểm trên phải có test e2e chứng minh: nhận 403 hoặc 401 khi làm sai vai trò hoặc sai chủ đơn.

## 8c. Bổ sung sau vòng đọc kiểm

### Người dùng chốt
- **Đơn kẹt sau khi đã có tài xế:**
  - Đơn ở ASSIGNED quá 15 phút, hoặc tài xế mất sóng quá 120 giây: hệ thống tự trả đơn về SEARCHING_DRIVER và tìm người khác.
  - Đơn ở PICKED_UP quá 1 giờ: worker quét hạn (trong dispatch-service, chạy mỗi 30 giây) gắn cờ `stuck`, và trang admin hiện cảnh báo đỏ. Admin có hai nút:
    - "Đánh dấu đã giao": chuyển sang DELIVERED với vai trò ADMIN.
    - "Hủy kèm lý do": chuyển sang CANCELLED với vai trò ADMIN, ghi lý do. Món đã lấy thì không trả kho. Đơn tiền mặt không hoàn tiền. Đơn trả thẻ thì có hoàn tiền.
  - Không đơn nào tự động FAILED sau khi đã lấy hàng.
- **Tài xế người thật:**
  - Dùng GPS trình duyệt thật khi đang ở trong Đà Nẵng hoặc Huế.
  - Khi `DEMO_MODE=true`, trang tài xế có thêm nút **"Lái thử"**: chọn một điểm trên bản đồ, trình duyệt tự đi theo đường OSM (dùng `packages/geo/roads` bản cho trình duyệt, hoặc API `/api/v1/location/route`) và gửi vị trí qua đúng `/api/v1/location/ping`.
  - Location-service không có lối tắt riêng cho chế độ này.
- **Xe ôm có chat và đánh giá tài xế:**
  - Chat-review-service chấp nhận đơn RIDE: người tham gia là khách và tài xế, `restaurantId` và `merchantUserIds` có thể rỗng.
  - Thêm loại đánh giá `target_type='DRIVER'` (1 đến 5 sao kèm bình luận), chỉ khách của đơn được đánh giá, và chỉ sau DELIVERED. Đơn FOOD vẫn đánh giá quán như cũ.

### Quyết định của Claude (người dùng xem lại khi đọc)
1. **Demo tăng giá.** 100 đơn với 300 bot rảnh không vượt ngưỡng 1,5, nên trang admin dùng nút **"Giờ cao điểm" {city}**, gồm hai bước:
   - cho khoảng 80% bot của thành phố đó tạm offline;
   - bắn 150 đơn xe ôm tiền mặt từ khách bot.

   Hệ số tăng giá tăng thật theo cung và cầu. Nút **"Hết cao điểm"** cho bot online trở lại. Nút `burst` riêng vẫn giữ.
2. **Test chạy được lặp lại.**
   - Test e2e dùng `demo/bots {count:0}` cho thành phố đang test trước khi chạy. Trong mỗi test, tài xế là tài khoản thật do test điều khiển qua API.
   - Riêng `13-no-double-assign` và `03-dispatcher-failover` bật bot lại.
   - Tiêu chí của failover: trong vòng 10 giây sau khi kill, mọi job mà dispatch-1 đang giữ phải được dispatch-2 nhận lại (đổi chủ hạn thuê, xem trong `/metrics` hoặc Redis). Trong vòng 60 giây, mọi đơn phải ở ASSIGNED hoặc ở một trạng thái kết thúc. Không đơn nào bị gán hai lần.
3. **Chốt giá.**
   - `POST /rides/quote` lưu báo giá vào Redis `gf:quote:<id>` với TTL 120 giây, gắn với người dùng.
   - `POST /rides` có `quoteId` còn hạn thì dùng đúng giá đó. Hết hạn thì tính lại và trả 409 `QUOTE_EXPIRED` kèm báo giá mới.
   - Phí giao đồ ăn được tính lại ở checkout. Khuyến mãi và ngưỡng miễn phí giao trong `pricing.pipeline.js` vẫn áp dụng như cũ, chạy sau khi đã tính phí theo km nhân hệ số tăng giá. Nhờ vậy test cũ về khuyến mãi vẫn đúng.
4. **ADR và ranh giới dữ liệu.**
   - Việc đầu tiên của kế hoạch là viết ADR mới (`ADR-0xx live location & dispatch`), ghi lại các quyết định trong tài liệu này. Bản thiết kế này được người dùng duyệt thì coi như ADR đã duyệt.
   - Để không vi phạm ADR 0004 (không truy cập DB của dịch vụ khác):
     - dispatch-service lấy thông tin đơn qua API nội bộ của order-service, không đọc bảng `orders`;
     - `driver_trail` thuộc riêng location-service;
     - ghi nhận tiền mặt đi bằng sự kiện `CashCollected`, do payment-service ghi bảng `payments`;
     - driver-bot lấy danh sách tài khoản bot từ file `scripts/demo/data/v1/sim-accounts.json` do generator sinh ra, rồi đăng nhập qua API, không đọc bảng `users`.

## 9. Để lại cho người làm

- Cấu trúc file bên trong mỗi dịch vụ, theo khuôn các app hiện có.
- Định dạng nén đồ thị đường, miễn là file dưới khoảng 15 MB mỗi thành phố và nạp dưới 2 giây.
- Chi tiết giao diện React (màu, bố cục), miễn đúng nội dung ở mục 7.
- Tên sự kiện phụ, miễn đăng ký đủ ba chỗ.
