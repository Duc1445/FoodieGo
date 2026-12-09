# GoFood v2 Live Merge — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Đưa phần thời gian thực của GoFood v2 vào FoodieGo và chạy nó trên Redis, RabbitMQ và Postgres thật. Phần này gồm định vị tài xế, tự ghép đơn kiểu mời nhận, bản đồ trực tiếp, xe ôm, tăng giá, Huế, mất sóng, failover và thanh toán tiền mặt.

**Architecture:** Thêm 3 dịch vụ mới:
- `location-service` (:3007): nhận GPS và lưu vào Redis GEO.
- `dispatch-service` (:3008): chạy 2 bản, dùng hàng đợi có hạn thuê, khóa có số thứ tự và lời mời 15 giây.
- `realtime-gateway` (:3009): WebSocket, nguồn tin là Redis pub/sub.

Ngoài ra có thêm container `driver-bot`, bot chạy theo đường OSM, và gói dùng chung `packages/geo`. Order-service vẫn là nơi duy nhất ghi trạng thái đơn. Dịch vụ khác gọi API nội bộ của nó, kèm `x-internal-token` và số thứ tự khóa.

**Tech Stack:**
- Node 20 ESM `.js`, Express 4, `ioredis` ^5, `ws` ^8, `jsonwebtoken`, `pg`.
- `@foodiego/rabbit` cho consumer RabbitMQ.
- React 19, TanStack Query, zustand, `react-leaflet` 5.
- Test: `node --test` cho các gói và app mới. App cũ giữ jest, web giữ vitest.

**Spec:** `docs/superpowers/specs/2026-12-09-gofood-v2-live-merge-design.md`. Executor đọc cả spec lẫn plan. Plan không nhắc lại lý do thiết kế.

## Global Constraints

- **Nhánh và commit:**
  - Làm trên nhánh `feat/v2-update`. Commit nhỏ theo từng task.
  - **Không** thêm dòng `Co-Authored-By` hay nhắc tới AI trong commit. Không push. Không commit vào `real`.
  - Chỉ `git add` đích danh file của task, không dùng `git add -A`. Working tree có sẵn thay đổi chưa commit của người khác: `scripts/demo/data/v1/*.json`, `v2_update/`, `test-results/`.
- **Không chạy `pnpm install` hay `pnpm add`, không sửa `pnpm-lock.yaml`.** Task 0 đã tạo sẵn `package.json` và cài đủ thư viện cho mọi gói và app mới. Thiếu thư viện thì báo lại, không tự cài, vì các subagent chạy song song.
- **Ngôn ngữ:** backend mới viết ESM `.js` (`"type":"module"`). Web viết TypeScript.
- **Migration:** chỉ thêm file mới `infrastructure/postgres/migrations/020_v2_live_dispatch.sql`. Không sửa migration cũ.
- **Sự kiện RabbitMQ mới:** đăng ký đủ ba chỗ: `packages/rabbit/src/registry/event.registry.js`, `packages/contracts/index.js`, `packages/contracts/events/v1/<name>.schema.json`. Schema là strict.
- **Vai trò:**
  - JWT có dạng `{id, role}` với role chữ thường: customer, driver, merchant, admin.
  - Mỗi dịch vụ mới tự kiểm JWT bằng `jsonwebtoken` và `process.env.JWT_SECRET` (mặc định dev `supersecretjwtkey`).
  - `driverId` hay `userId` **luôn** lấy từ `req.user.id`, không bao giờ lấy từ body.
- **Lời gọi nội bộ:** header `x-internal-token` so bằng `crypto.timingSafeEqual` trên sha256 (xem `apps/order-service/src/routes/internal.routes.js`). Token đọc từ `INTERNAL_SERVICE_TOKEN`, mặc định dev `dev-only-internal-token`. Dùng `requireSecret` của `@foodiego/shared-auth`.
- **Redis:** `REDIS_URL` mặc định `redis://:redis123@redis:6379`.
- **Hằng số từ spec:**
  - Hai thành phố: Đà Nẵng bật, Huế tắt.
  - Giá: `baseFareVnd` là 15000 ở Đà Nẵng và 14000 ở Huế, `baseKm` 2, `perKmVnd` 5000. Làm tròn tới 1000.
  - Tăng giá: `surgeThresholdRatio` 1.5, `surgeMax` 2.5, sàn khi đã tăng là 1.25.
  - Tìm tài xế: `searchRadiiKm` [2,5,8], mỗi mức 40 giây. `offerTimeoutSec` 15, `searchTimeoutSec` 120.
  - Hạn thuê việc 2000 ms, quét mỗi 500 ms.
  - Có mặt: ping trong vòng 30 giây. Mất sóng: hiện sau 10 giây. Thời gian giữ chuyến: 120 giây.
  - ASSIGNED quá 15 phút thì trả đơn về hàng đợi. PICKED_UP quá 1 giờ thì gắn cờ `stuck`.
  - Vết đường đi: 15 giây một điểm, giữ 30 ngày.
  - GPS 3 giây một lần, giới hạn 2 ping mỗi giây mỗi tài xế, lô gửi bù tối đa 200 điểm, tốc độ tối đa 120 km/h.
  - Bot: Đà Nẵng 300 (tối đa 600), Huế 60. Chấp nhận khoảng 85% lời mời, trễ 2 đến 6 giây, chạy 20 đến 35 km/h.
  - Báo giá giữ 120 giây.
  - Giờ cao điểm: cho 80% bot nghỉ và bắn 150 đơn.

## Hợp đồng chung (mọi task tuân theo)

### Cổng và biến môi trường
| Dịch vụ | Cổng | Biến môi trường riêng |
|---|---|---|
| location-service | 3007 | `PORT, REDIS_URL, JWT_SECRET, CITIES_FILE, DATABASE_URL, DEMO_MODE` |
| dispatch-service ×2 | 3008 (chỉ dispatch-1 mở ra host) | `PORT, INSTANCE_ID=dispatch-1\|dispatch-2, REDIS_URL, RABBITMQ_URL, ORDER_SERVICE_URL=http://order-service:3003, INTERNAL_SERVICE_TOKEN, JWT_SECRET, CITIES_FILE, DEMO_MODE` |
| realtime-gateway | 3009 | `PORT, REDIS_URL, JWT_SECRET, ORDER_SERVICE_URL, INTERNAL_SERVICE_TOKEN, ALLOWED_ORIGINS` |
| driver-bot | — | `GATEWAY_URL=http://gateway:3000, REALTIME_URL=ws://realtime-gateway:3009, REDIS_URL, SIM_ACCOUNTS_FILE, SIM_PASSWORD, CITIES_FILE, BOTS_DANANG=300, BOTS_HUE=60` |
| web | 8080 | `VITE_REALTIME_URL` (mặc định `ws://localhost:3009`), `VITE_DEMO_MODE` |

`CITIES_FILE=/app/config/cities.json`, bind-mount từ `config/cities.json` ở gốc repo.

### Redis keys (prefix `gf:`)
| Key | Kiểu | Nội dung | Ai ghi |
|---|---|---|---|
| `gf:geo:<city>` | GEO | member = driverId | location |
| `gf:drv:<driverId>` | HASH | `lat,lng,cityId,ts,online(0/1),status(AVAILABLE\|BUSY\|OFFLINE),orderId` | location ghi lat, lng, ts, online. dispatch ghi status, orderId |
| `gf:fencing` | STRING (INCR) | token toàn cục | dispatch |
| `gf:lock:order:<orderId>` | STRING PX 20000 | token | dispatch |
| `gf:lock:drv:<driverId>` | STRING NX PX 20000 | orderId | dispatch |
| `gf:dispatch:pending` | ZSET | score=dueAtMs, member=orderId | dispatch |
| `gf:dispatch:leases` | ZSET | score=leaseUntilMs, member=orderId | dispatch |
| `gf:job:<orderId>` | HASH | `orderId,cityId,serviceType,pickupLat,pickupLng,dropoffLat,dropoffLng,startedAtMs,declined(JSON[]),leaseOwner,fareVnd,cashVnd,distanceM,restaurantName` | dispatch |
| `gf:offer:<orderId>` | HASH | `driverId,expiresAtMs,token` | dispatch |
| `gf:offer:drv:<driverId>` | STRING | orderId | dispatch |
| `gf:surge:<city>` | STRING | multiplier, ví dụ "1.00" | dispatch |
| `gf:quote:<quoteId>` | STRING JSON EX 120 | `{userId,cityId,pickup,dropoff,distanceM,fareVnd,surgeMultiplier}` | order |
| `gf:dispatch:hb:<instance>` | STRING PX 3000 | ms | dispatch |
| `gf:trail:last:<driverId>` | STRING | ms của lần ghi vết gần nhất | location |
| `gf:rl:loc:<driverId>:<sec>` | STRING EX 2 | bộ đếm | location |

### Kênh pub/sub và tin nhắn (JSON, luôn có `type`, `ts`)
- **`gf:rt:city:<city>`**, chỉ admin nghe:
  - `LocationUpdated {driverId,cityId,lat,lng,status,heading?}`
  - `OrderStatusChanged {orderId,cityId,serviceType,from,to,driverId?,pickup:{lat,lng}}`
  - `SurgeUpdated {cityId,multiplier,searching,available}`
  - `DriverConnectionLost {driverId,orderId,cityId,sinceMs}`
  - `OrderStuck {orderId,cityId}`
- **`gf:rt:driver:<driverId>`:**
  - `DispatchOffer {orderId,serviceType,cityId,pickup,dropoff,distanceM,fareVnd,cashToCollectVnd,restaurantName?,expiresAtMs}`
  - `OfferRevoked {orderId,reason}`
  - `OrderStatusChanged` cho đơn của tài xế đó.
- **`gf:rt:order:<orderId>`:**
  - `OrderStatusChanged`
  - `DriverLocation {orderId,driverId,lat,lng,heading?}`
  - `DriverConnectionLost`
- **`gf:ctl:bots`**, lệnh demo gửi driver-bot:
  - `{cmd:'dead-zone',city,count,seconds}`
  - `{cmd:'set-count',city,count}`
  - `{cmd:'peak',city,fraction:0.8,orders:150}`
  - `{cmd:'peak-end',city}`
  - `{cmd:'burst',city,count}`

Location-service publish `DriverLocation` vào `gf:rt:order:<orderId>` khi `gf:drv` của tài xế có `orderId`. Order-service publish `OrderStatusChanged` vào cả ba loại kênh: city, order, và driver nếu đơn có tài xế. Việc publish nằm trong `changeOrderStatus`, ngay sau khi transaction commit.

### HTTP API
Mọi API public đi qua gateway `:3000` và cần `Authorization: Bearer`. Lỗi trả về dạng `{success:false, code, message}`.

**order-service, public:**
- `POST /api/v1/rides/quote` `{pickup:{lat,lng}, dropoff:{lat,lng}}` (customer)
  - 200 `{quoteId,cityId,distanceM,fareVnd,surgeMultiplier,expiresAtMs,polyline:[[lat,lng]]}`
  - 400 `CITY_NOT_SERVED` nếu hai điểm không cùng một thành phố đang bật.
- `POST /api/v1/rides` `{quoteId,pickup,dropoff,pickupAddress?,dropoffAddress?,paymentMethod:'cash'}` (customer)
  - 201 `{data:order}`, đơn ở SEARCHING_DRIVER.
  - 409 `QUOTE_EXPIRED` `{quote}`.
- `GET /api/v1/cart/delivery-quote?addressId=` (customer) → `{distanceM,deliveryFee,surgeMultiplier,cityId}`.
- `POST /api/v1/orders/:id/driver-status` `{status:'PICKED_UP'|'DELIVERED'}` (driver)
  - Chỉ khi `orders.driver_id` bằng `req.user.id`, ngược lại 403 `NOT_YOUR_ORDER`.
- `POST /api/v1/orders/:id/cancel` (đã có): mở rộng cho RIDE ở SEARCHING_DRIVER hoặc ASSIGNED.
- `POST /api/v1/admin/orders/:id/resolve` `{action:'DELIVERED'|'CANCELLED', reason}` (admin, chỉ cho đơn ở PICKED_UP).
- Order DTO (chi tiết và danh sách) thêm: `serviceType, cityId, pickup:{lat,lng}, dropoff:{lat,lng}, distanceM, surgeMultiplier, driverId, stuck`.

**order-service, internal** (`/internal`, cần `x-internal-token`, không đi qua gateway):
- `GET /internal/orders/:id`
  - Đã có. Thêm các trường `serviceType, cityId, pickup, dropoff, driverId, userId, distanceM, deliveryFee, total, paymentMethod, restaurantName`.
  - `merchantUserIds` trả `[]` với đơn RIDE.
- `GET /internal/dispatch/searching` → `[{orderId,cityId,serviceType,pickup,dropoff,distanceM,fareVnd,cashVnd,restaurantName,searchStartedAtMs}]`.
- `POST /internal/orders/:id/assign` `{driverId,fencingToken}`
  - 200 `{data:order}`.
  - 409 `STALE_FENCING_TOKEN`, hoặc 409 `INVALID_TRANSITION`.
- `POST /internal/orders/:id/fail` `{reason,fencingToken}`: SEARCHING_DRIVER → FAILED.
- `POST /internal/orders/:id/requeue` `{reason,fencingToken}`: ASSIGNED → SEARCHING_DRIVER và xóa `driver_id`.
- `POST /internal/orders/:id/flag-stuck`.
- Ghi có điều kiện số thứ tự: `UPDATE orders SET …, dispatch_fencing_token=$t WHERE id=$id AND status=$expected AND dispatch_fencing_token < $t RETURNING *`. Không có dòng nào thì 409. Khi phân biệt được thì trả `STALE_FENCING_TOKEN`, ngược lại `INVALID_TRANSITION`.

**location-service:**
- `POST /api/v1/location/ping` (driver)
  - Body `{lat,lng,heading?,speedKmh?,recordedAtMs}` hoặc `{pings:[…]}`.
  - 202 `{accepted,dropped}`. 429 `RATE_LIMITED`.
- `POST /api/v1/location/online`, `POST /api/v1/location/offline` (driver) → `{status}`.
- `GET /api/v1/location/me` (driver) → `gf:drv` hash.
- `GET /api/v1/location/route?from=lat,lng&to=lat,lng` (driver hoặc customer) → `{polyline,distanceM}`.

**dispatch-service:**
- `GET /api/v1/dispatch/offers/current` (driver) → `{data:offer|null}`.
- `POST /api/v1/dispatch/offers/:orderId/accept` (driver)
  - 200 `{data:{orderId,status:'ASSIGNED'}}`.
  - 404 `OFFER_NOT_FOUND`, 410 `OFFER_EXPIRED`, 403 `NOT_YOUR_OFFER`.
- `POST /api/v1/dispatch/offers/:orderId/decline` (driver).
- `POST /api/v1/dispatch/orders/:orderId/release` (driver, đơn ở ASSIGNED).
- `GET /api/v1/admin/live/snapshot?city=` (admin) → `{cityId, drivers:[{id,lat,lng,status,lost}], searching:[{orderId,lat,lng,serviceType}], surge, dispatchers:{'dispatch-1':bool,'dispatch-2':bool}, stuck:[orderId]}`.
- `GET /api/v1/admin/live/cities` (admin) → `[{id,name,enabled,center,bbox}]`.
- Khi `DEMO_MODE=true`, `POST /api/v1/admin/live/demo/<action>` (admin) với các action:
  - `kill-dispatcher {instance}`
  - `dead-zone {city,count,seconds}`
  - `burst {city,count}`
  - `peak {city}`
  - `peak-end {city}`
  - `city {id,enabled}`
  - `bots {city,count}`

  Khi tắt demo thì trả 404.
- `GET /health` → `{instance}`. `GET /metrics` theo định dạng Prometheus text.

**realtime-gateway:** `GET ws://host:3009/ws[?city=<id>][&orderId=<id>]`. JWT **không đặt trong URL**: client mở `new WebSocket(url, ['bearer', jwt])`, server đọc token từ header `Sec-WebSocket-Protocol` (phần tử sau `bearer`) và chọn subprotocol `bearer` khi bắt tay. Log truy cập không ghi query string của `/ws`.
- admin có `city` thì nghe `gf:rt:city:<city>`.
- driver tự nghe `gf:rt:driver:<id>`.
- customer có `orderId` thì nghe `gf:rt:order:<id>`, sau khi order-service xác nhận `userId` khớp.
- Mỗi 2 giây gửi admin `DispatcherStatus {instances:{…}}`, đọc từ `gf:dispatch:hb:*`.
- Không có token hoặc token sai: đóng kết nối với code 4401. Sai quyền: code 4403.

### Sự kiện RabbitMQ mới
- `OrderStatusChanged.payload`: thêm `serviceType` (string), `driverId` (string), `dropoffLat`, `dropoffLng` (number).
- **`CashCollected`** (`foodiego.payment.events`), payload `{orderId, amount, currency:'VND', driverId}`. Order-service phát khi đơn tiền mặt chuyển sang DELIVERED. Payment-service nghe và ghi `payments(method='cash', status='CAPTURED')`.

### Chữ ký của `packages/geo` (`@foodiego/geo`)
- `loadCities(file) → CityRegistry`, có các hàm:
  - `get(id)`, `list()`, `enabled()`, `reloadIfChanged()`, `cityForPoint(lat,lng) → id|null`, `isInCity(id,lat,lng) → bool`.
  - `setEnabled(id,bool)`: ghi lại vào file.
- `loadRoadGraph(cityId, dataDir?) → RoadGraph`, có các hàm:
  - `nearestNode(lat,lng) → idx`
  - `route(fromLatLng, toLatLng) → {polyline:[[lat,lng]], distanceM} | null`
  - `randomNode(rng?) → idx`
  - `node(idx) → [lat,lng]`
- `quote({city, distanceM, surge}) → {fareVnd, km}`
- `surgeMultiplier({searching, available, threshold, max}) → number`
- `haversineM(a, b) → meters`
- `export const DATA_DIR`

## Review Focus

1. **Hai thao tác đồng thời trên cùng một đơn:** tài xế bấm Nhận đúng lúc lời mời hết hạn, hoặc hai bản dispatch cùng xử lý một đơn. Đơn chỉ được có một tài xế, và tài xế thua cuộc nhận 410 hoặc 409. Test thuộc Task 6.
2. **Ping cũ hoặc trùng sau khi gửi bù, và ping "dịch chuyển tức thời":** ping cũ không được đè vị trí mới, ping có tốc độ quá 120 km/h bị bỏ. Test thuộc Task 5.
3. **Hủy đơn tiền mặt ở mọi trạng thái được phép:** không phát `RefundPaymentCommand`, và không bao giờ phát `PaymentRequested`. Test thuộc Task 4.
4. **Địa chỉ hoặc điểm đón nằm ngoài thành phố đang bật, hoặc hai điểm ở hai thành phố khác nhau:** trả 400 và không tạo đơn. Test thuộc Task 4.
5. **Mất kết nối WebSocket và kết nối lại:** client không lặp kết nối vô hạn, và lời mời đang treo vẫn hiện lại nhờ `GET /offers/current`. Test thuộc Task 8 (hook, dùng fake timers) và Task 9.

---

## Task 0 (main Claude, tuần tự): dựng khung gói và cài thư viện

- [ ] Tạo `package.json` cho các gói và app mới:
  - `packages/geo` và `packages/realtime`: dependencies `ioredis ^5`, `jsonwebtoken ^9`, devDependency `ioredis-mock ^8`.
  - `apps/location-service`, `apps/dispatch-service`, `apps/realtime-gateway`, `apps/driver-bot`.
  - Mỗi app có `"type":"module"`, script `start` là `node src/index.js` và `test` là `node --test test/`. Dependencies gồm `express`, `ioredis`, `jsonwebtoken`, `ws ^8`, `pg`, `@foodiego/geo`, `@foodiego/realtime`, riêng dispatch thêm `@foodiego/rabbit` và `@foodiego/contracts`. devDependency là `ioredis-mock`.
- [ ] Thêm `@foodiego/geo` và `@foodiego/realtime` (`workspace:*`) vào `order-service`, `identity-service` và `apps/web`. Trong web, chỉ dùng `@foodiego/realtime/types` nếu cần.
- [ ] Chạy `pnpm install` một lần. Kỳ vọng: exit 0 và lockfile được cập nhật.
- [ ] Commit: `chore: scaffold live packages and install dependencies`.

## Đợt A: nền móng (2 task song song)

### Task 1: `packages/geo` và dữ liệu đường OSM

**Files:**
- Create: `packages/geo/package.json` (tên `@foodiego/geo`, `"type":"module"`, test `node --test test/`)
- Create: `packages/geo/src/{index,cities,roads,pricing,surge,haversine}.js`
- Create: `packages/geo/data/roads-danang.json.gz`, `packages/geo/data/roads-hue.json.gz`
- Create: `scripts/osm/fetch-roads.mjs`
- Create: `config/cities.json`
- Test: `packages/geo/test/{cities,roads,pricing,surge}.test.js`

**Interfaces:**
- Produces: các chữ ký trong "Chữ ký của `packages/geo`" ở trên. Dữ liệu đồ thị có dạng `{nodes:[[lat,lng]], edges:[[a,b,meters]]}`.

- [ ] **Step 1: Viết `config/cities.json`.**
  - Hai thành phố có id `danang` và `hue`. Lấy bbox và center từ `D:\Document\Lab1\gofood-se403-v2fix\src\config\cities.json`. Đà Nẵng `enabled:true`, Huế `enabled:false`.
  - Thêm các trường `baseKm:2, perKmVnd:5000, surgeMax:2.5, offerTimeoutSec:15, searchTimeoutSec:120`.
- [ ] **Step 2: Viết `scripts/osm/fetch-roads.mjs <cityId>`.**
  - POST lên `https://overpass-api.de/api/interpreter` với truy vấn `way["highway"~"^(trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|trunk_link|primary_link|secondary_link|tertiary_link)$"](bbox);(._;>;);out;`.
  - Dựng đồ thị vô hướng, cạnh mang số mét theo haversine. Giữ thành phần liên thông lớn nhất, gộp các nút bậc 2 không cần thiết.
  - Ghi ra `packages/geo/data/roads-<city>.json.gz`.
  - Chạy cho cả hai thành phố. Kỳ vọng: mỗi file dưới 15 MB, Đà Nẵng có trên 5.000 nút.
- [ ] **Step 3: Viết test (fail trước).**
  - `cities.test.js`:
    - `isInCity('danang',16.0544,108.2022) === true`
    - `cityForPoint(16.4637,107.5909) === null` khi Huế tắt
    - `setEnabled('hue',true)` rồi `reloadIfChanged()` thì `cityForPoint` trả `'hue'`. Test dùng một file tạm.
  - `pricing.test.js`:
    - `quote({city:dn,distanceM:1500,surge:1}).fareVnd === 15000`
    - `quote({city:dn,distanceM:4200,surge:1}).fareVnd === 26000`. Phép tính: 15000 + 2,2 × 5000 = 26000.
    - `quote({city:dn,distanceM:4200,surge:1.5}).fareVnd === 39000`
  - `surge.test.js`:
    - `surgeMultiplier({searching:10,available:100,threshold:1.5,max:2.5}) === 1`
    - `({searching:150,available:60})`: ratio ≈ 2,52, kết quả 1,51, nằm trong khoảng [1.25, 2.5]
    - `({searching:5,available:0}) === 2.5`
    - Khi đã tăng thì không thấp hơn 1.25.
  - `roads.test.js`:
    - `route()` giữa Cầu Rồng (16.0611,108.2272) và Chợ Hàn (16.0680,108.2240) trả về `distanceM` trong khoảng 500 đến 3000.
    - Mọi điểm của polyline đều là nút của đồ thị.
    - 200 `randomNode()` liên tiếp đều cho tọa độ nằm trong bbox và **không có điểm nào nằm trong vùng biển** `lng > 108.255 && lat < 16.10`, tức vùng biển phía đông Đà Nẵng.
- [ ] **Step 4: Chạy `pnpm --filter @foodiego/geo test`.** Kỳ vọng: FAIL vì chưa có module.
- [ ] **Step 5: Cài đặt các module trong `src/`.**
  - `roads.js` tìm nút gần nhất bằng lưới ô 0,005 độ, tìm đường bằng A* với heuristic haversine.
  - `cities.js` nhớ mtime của file và chỉ đọc lại khi mtime đổi.
- [ ] **Step 6: Chạy test.** Kỳ vọng: PASS.
- [ ] **Step 7: Commit.** `feat(geo): city registry, OSM road graph, pricing and surge`.

### Task 2: migration, contracts, shared realtime, ADR, client web dùng chung

**Files:**
- Create: `infrastructure/postgres/migrations/020_v2_live_dispatch.sql`
- Modify: `packages/contracts/events/v1/order-status-changed.schema.json`
- Create: `packages/contracts/events/v1/cash-collected.schema.json`
- Modify: `packages/contracts/index.js`, `packages/rabbit/src/registry/event.registry.js`
- Create: `packages/realtime/package.json` (`@foodiego/realtime`), `packages/realtime/src/index.js`
- Create: `docs/adr/ADR-0xx-live-location-dispatch.md`. Đánh số tiếp theo trong `docs/adr` hoặc `docs/architecture/adr`, tùy thư mục ADR nào đang có.
- Create: `apps/web/src/shared/realtime/useRealtime.ts`, `apps/web/src/shared/services/live.api.ts`, `apps/web/src/shared/realtime/types.ts`
- Test: `packages/realtime/test/realtime.test.js`, `packages/contracts/tests/live-contracts.spec.js`, `apps/web/src/shared/realtime/useRealtime.test.ts`

**Interfaces:**
- Produces, từ `@foodiego/realtime`:
  - `createRedis(url = process.env.REDIS_URL) → ioredis`
  - `keys`: một object chứa các hàm tạo key, theo đúng bảng Redis keys. Ví dụ `keys.drv(id)`, `keys.geo(city)`, `keys.job(id)`.
  - `channels`: `channels.city(id)`, `channels.driver(id)`, `channels.order(id)`, `channels.ctlBots`.
  - `publish(redis, channel, msg) → Promise<void>`: tự thêm `ts`.
  - `verifyInternalToken(req) → bool`.
  - `authJwt(requiredRoles[]) → express middleware`: đặt `req.user`, trả 401 hoặc 403.
- Produces, cho web:
  - `useRealtime({city?, orderId?, onMessage}) → {connected:boolean}`. Kết nối lại với độ trễ 1, 2, 4, 8, 15 giây. Khi unmount thì đóng hẳn, không kết nối lại.
  - `live.api.ts`: hàm cho từng endpoint mới, gồm `quoteRide, createRide, getDeliveryQuote, driverStatus, adminResolve, ping, goOnline, goOffline, getMyLocation, getRoute, currentOffer, acceptOffer, declineOffer, releaseOrder, liveSnapshot, liveCities, demo(action, body)`.
  - `types.ts`: kiểu cho các tin nhắn realtime ở trên.

- [ ] **Step 1: Viết migration 020** đúng như spec mục 6.3. Thêm các ràng buộc:
  - `orders_service_type_check`, cùng CHECK `(service_type='FOOD' AND restaurant_id IS NOT NULL) OR (service_type='RIDE' AND pickup_lat IS NOT NULL AND dropoff_lat IS NOT NULL)`.
  - Cột `orders.stuck BOOLEAN NOT NULL DEFAULT false` và `orders.search_started_at TIMESTAMPTZ`.
  - Cột `reviews` cho đánh giá tài xế: kiểm bảng review của `chat_review` trong migration 019, thêm `target_type VARCHAR(16) DEFAULT 'RESTAURANT'` và `driver_id UUID NULL` vào đó.
  - Bảng `driver_trail` cùng index.
  - Backfill `restaurants.city_id='danang'`.
  - Toàn bộ file idempotent, dùng `IF NOT EXISTS`.
- [ ] **Step 2: Viết test contracts (fail trước).** `CashCollected` hợp lệ khi có `{orderId,amount,currency:'VND',driverId}` và không hợp lệ khi thiếu `amount`. `OrderStatusChanged` chấp nhận `serviceType` và `driverId`. `EventRegistry.getTopicFor('CashCollected') === 'foodiego.payment.events'`.
- [ ] **Step 3: Cài đặt** schema và hai chỗ đăng ký. Chạy `pnpm --filter @foodiego/contracts test`, `pnpm --filter @foodiego/rabbit test` và `pnpm run test:contracts`. Kỳ vọng: PASS.
- [ ] **Step 4: Viết test cho `@foodiego/realtime`.**
  - `keys.lockOrder('x') === 'gf:lock:order:x'`.
  - `authJwt(['driver'])`: token customer trả 403, không có token trả 401, token driver thì `req.user.id` được đặt.
  - `verifyInternalToken`: token sai trả false.

  Sau đó cài đặt và chạy cho PASS.
- [ ] **Step 5: Viết test cho `useRealtime` bằng vitest, dùng fake timers và một lớp WebSocket giả.** Ba trường hợp:
  - Sau khi đóng lần 1 thì kết nối lại sau 1000 ms, lần 2 sau 2000 ms.
  - Unmount thì không còn kết nối lại nữa.
  - token lấy từ `useAuthStore`, gửi qua subprotocol `['bearer', token]` (không nằm trong URL), cùng `city` hoặc `orderId`.

  Sau đó cài đặt và chạy `pnpm --filter web test -- useRealtime` cho PASS.
- [ ] **Step 6: Viết ADR.** Tóm tắt spec mục 4, 6 và 8c, ghi rõ ranh giới dữ liệu và ghi "Approved by Nguyễn Thế Huy 09/12/2026 via design spec".
- [ ] **Step 7: Commit** hai lần:
  - `feat(platform): migration 020, CashCollected contract, realtime helpers`
  - `feat(web): realtime hook and live API client`

---

## Đợt B: dịch vụ và giao diện (7 task song song, sau đợt A)

Mỗi task chỉ sửa file của mình. App mới theo khuôn `apps/inventory-service`: có `src/index.js`, `src/app.js` export `createApp(deps)` để test không cần mạng, cùng `Dockerfile`, `package.json` và `CONTEXT.md`. Dockerfile chép từ `apps/inventory-service/Dockerfile`, chỉ đổi `WORKDIR`.

### Task 3: driver-bot và dữ liệu mẫu

**Files:**
- Create: `apps/driver-bot/{package.json,Dockerfile,CONTEXT.md}`, `apps/driver-bot/src/{index,bot,fleet,customer-burst}.js`
- Modify: `scripts/demo/generate-realistic-data.js` cùng các seeder/mapper liên quan trong `scripts/demo/` (thêm cột mới)
- Test: `apps/driver-bot/test/bot.test.js`, `scripts/demo/test/sim-data.test.mjs`

**Interfaces:**
- Consumes: `@foodiego/geo` (`loadRoadGraph`, `loadCities`), `@foodiego/realtime` (`createRedis`, `channels.ctlBots`), HTTP API ở trên, WebSocket.
- Produces:
  - File `scripts/demo/data/v1/sim-accounts.json`, dạng `{drivers:[{email,cityId}], customers:[{email,cityId,addressId,lat,lng}]}`.
  - `class Bot {constructor({email,cityId,graph,http,ws,rng}); start(); stop(); enterDeadZone(sec)}`.
  - `class Fleet {setCount(city,n); peak(city,fraction); peakEnd(city)}`.

- [ ] **Step 1: Viết test cho generator.**
  - Sau khi chạy generator, `sim-accounts.json` có 360 tài xế (300 `danang`, 60 `hue`) và 50 khách.
  - Mọi quán và địa chỉ đều có `latitude/longitude/city_id`, và tọa độ trùng một nút của đồ thị đường (sai lệch dưới 1 m).
  - Có 4 quán `hue`, mỗi quán có món và tồn kho.
- [ ] **Step 2: Sửa generator.**
  - Kéo tọa độ về `nearestNode`.
  - Seed tài xế bot: email `bot-dn-001@sim.foodiego.vn`, mật khẩu từ `SIM_PASSWORD` (mặc định `123456`), `is_simulated=true`, `approval_status='APPROVED'`, `vehicle_type='motorbike'`.
  - Seed khách bot, mỗi khách có một địa chỉ có tọa độ.
  - Seeder ghi các cột mới.

  Chạy test cho PASS. **Không** sửa tay JSON trong `data/v1`.
- [ ] **Step 3: Viết test cho Bot** với HTTP và WS giả, `rng` có seed cố định:
  - Sau `start()`, bot gọi login rồi `POST /location/online`. Cứ 3000 ms gửi `ping` một lần.
  - Hai ping liên tiếp cách nhau không quá 35 km/h × 3 s ≈ 30 m, và mọi ping là điểm nằm trên polyline của đồ thị.
  - Nhận `DispatchOffer` với rng cho giá trị dưới 0,85: gọi `acceptOffer` sau 2000 đến 6000 ms. Với rng từ 0,85 trở lên: không gọi gì.
  - Sau khi nhận chuyến, bot đi tới pickup, gọi `driverStatus PICKED_UP`, đi tới dropoff, gọi `DELIVERED`.
  - `enterDeadZone(45)`: trong 45 giây không gọi `ping`, sau đó gọi đúng một lần `ping({pings:[…]})` với khoảng 15 điểm.
- [ ] **Step 4: Cài đặt `Bot`, `Fleet` và `index.js`.**
  - `index.js` đọc `sim-accounts.json`, khởi động bot theo `BOTS_<CITY>`, rải đăng nhập 20 bot mỗi giây, rồi subscribe `gf:ctl:bots`.
  - `peak` đặt offline `fraction` bot (gọi `/location/offline`) và gọi `customer-burst` để 150 khách bot đặt xe ôm qua `quoteRide` và `createRide`, điểm đón và điểm đến là nút đường ngẫu nhiên cách nhau 1 đến 5 km.
  - Bot chỉ chạy ở thành phố đang bật. Gọi `reloadIfChanged` mỗi 2 giây.
- [ ] **Step 5: Chạy `pnpm --filter @foodiego/driver-bot test`.** Kỳ vọng: PASS.
- [ ] **Step 6: Commit.** `feat(driver-bot): OSM-routed driver bots and simulated customers`.

### Task 4: order-service, payment-service, identity-service (đơn, tiền mặt, xe ôm, API nội bộ)

**Files:**
- Modify: `apps/order-service/src/modules/order/services/order.service.js`, `…/order/repositories/order.repository.js`, `…/order/routes/order.routes.js`, `…/order/controllers/order.controller.js`
- Modify: `apps/order-service/src/modules/checkout/services/checkout.service.js`, `…/checkout/repositories/checkout.repository.js`, `…/pricing/pricing.pipeline.js`, `…/cart/routes/cart.routes.js`
- Create: `apps/order-service/src/modules/ride/{ride.routes.js,ride.service.js}`
- Modify: `apps/order-service/src/routes/internal.routes.js`, `apps/order-service/src/routes/admin.routes.js`, `apps/order-service/src/app.js`
- Modify: `apps/order-service/src/modules/delivery/{services/delivery.service.js,routes/delivery.routes.js}` (bỏ tự nhận)
- Modify: `apps/order-service/package.json` (thêm `@foodiego/geo`, `@foodiego/realtime`, và các pattern test mới vào `--testPathPattern`)
- Modify: `apps/payment-service/src/…` (consumer `CashCollected`), `apps/identity-service/src/modules/address/*` (nhận và trả `latitude, longitude, city_id`; điểm ngoài thành phố đang bật thì 400 `CITY_NOT_SERVED`)
- Test: `apps/order-service/src/__tests__/{cod-saga,ride,internal-dispatch,driver-status,admin-resolve,realtime-publish}.test.js`, `apps/payment-service/tests/cash-collected.test.js`, `apps/identity-service/…/address-location.test.js`

**Interfaces:**
- Consumes: `@foodiego/geo` (`loadCities`, `loadRoadGraph`, `quote`), `@foodiego/realtime` (`createRedis`, `publish`, `channels`, `keys`, `verifyInternalToken`), migration 020, `CashCollected`.
- Produces: toàn bộ API của order-service trong "Hợp đồng chung". Thêm `OrderService.changeOrderStatus(..., context)`, trong đó `context` nhận thêm `fencingToken` và `driverId`.

- [ ] **Step 1: Viết test (jest, mock repository, Redis và `_emit`), fail trước.**
  - `cod-saga`:
    - Đơn `payment_method='cash'`: `processInventoryReserved` không emit `PaymentRequested` và đặt `payment_status='COD_PENDING'`.
    - `merchantAccept` chạy được.
    - Hủy đơn cash không emit `RefundPaymentCommand`.
    - Đơn cash chuyển sang DELIVERED thì emit `CashCollected {amount: total}`.
  - `ride`:
    - Quote Đà Nẵng 4,2 km với surge 1.0 trả `fareVnd` 26000 và lưu `gf:quote:*` có EX 120.
    - Hai điểm ở Đà Nẵng và Huế, hoặc Huế đang tắt: trả 400 `CITY_NOT_SERVED`.
    - `createRide` với `quoteId` của người khác hoặc đã hết hạn: trả 409 `QUOTE_EXPIRED`.
    - `createRide` hợp lệ: đơn RIDE đi CREATED rồi SEARCHING_DRIVER, có `search_started_at`, `restaurant_id=null`, `total=fareVnd`.
    - Khách hủy được ở SEARCHING_DRIVER và ASSIGNED.
  - `internal-dispatch`:
    - `assign` với token 5 khi DB đang là 7: trả 409 `STALE_FENCING_TOKEN`.
    - `assign` hợp lệ: đặt `driver_id`, tạo dòng `delivery(status='accepted')`.
    - Thiếu hoặc sai `x-internal-token`: 401.
    - `fail`: đơn FOOD cash phát `ReleaseInventoryCommand`, không có Refund.
    - `requeue`: ASSIGNED về SEARCHING_DRIVER và `driver_id=null`.
    - `GET /internal/dispatch/searching`: chỉ liệt kê đơn ở SEARCHING_DRIVER.
  - `driver-status`:
    - Tài xế khác gọi: 403 `NOT_YOUR_ORDER`.
    - Đúng tài xế: ASSIGNED sang PICKED_UP, rồi sang DELIVERED.
  - `admin-resolve`:
    - Chỉ admin được gọi, chỉ cho đơn ở PICKED_UP.
    - Action CANCELLED với đơn cash thì không có Refund và không có ReleaseInventory.
  - `realtime-publish`: `changeOrderStatus` publish `OrderStatusChanged` vào `gf:rt:city:<city>` và `gf:rt:order:<id>`, và vào `gf:rt:driver:<id>` nếu có tài xế.
  - Checkout: địa chỉ không có tọa độ trả 400 `ADDRESS_NEEDS_LOCATION`. Phí giao bằng `quote(distanceM theo OSM từ quán tới địa chỉ, surge)`. Khuyến mãi và ngưỡng miễn phí giao trong `pricing.pipeline.js` áp dụng sau đó.
  - `GET /api/v1/cart/delivery-quote` trả `{distanceM,deliveryFee,surgeMultiplier,cityId}`.
  - Payment: consumer `CashCollected` chèn `payments` method cash, status CAPTURED, và idempotent.
  - Identity: address nhận và trả tọa độ, điểm ngoài thành phố trả 400.
- [ ] **Step 2: Chạy `pnpm --filter order-service test`** (tên filter theo `package.json`). Kỳ vọng: FAIL.
- [ ] **Step 3: Cài đặt order-service.**
  - Thêm `'dispatcher'` vào danh sách vai trò ở `order.service.js:15`.
  - `reconcile` không còn tạo dòng `delivery` 'waiting'.
  - `merchantAccept` đặt `search_started_at`.
  - Bỏ `GET /delivery?status=waiting` và `PATCH /delivery/:id/accept`. Hai route này trả 410 `SELF_ACCEPT_REMOVED`.
  - `PATCH /delivery/:id/status` gọi cùng logic với `driver-status`.
- [ ] **Step 4: Cài đặt payment consumer và address của identity.** Chạy test cả ba dịch vụ. Kỳ vọng: PASS, kể cả các test cũ trong pattern.
- [ ] **Step 5: Commit** ba lần, mỗi dịch vụ một commit:
  - `feat(order-service): cash on delivery, rides, internal dispatch API, realtime events`
  - `feat(payment-service): record cash collected`
  - `feat(identity-service): address coordinates`

### Task 5: location-service

**Files:**
- Create: `apps/location-service/{package.json,Dockerfile,CONTEXT.md}`, `apps/location-service/src/{index,app,ingest,trail,presence}.js`
- Test: `apps/location-service/test/{ingest,ratelimit,trail,route}.test.js`

**Interfaces:**
- Consumes: `@foodiego/geo`, `@foodiego/realtime`, bảng `driver_trail`.
- Produces: API location trong "Hợp đồng chung", cùng các trường lat, lng, ts, online trong `gf:drv:<id>`. Location-service **không ghi** `status`, trừ một trường hợp: lúc online/offline mà tài xế không có `orderId` thì đặt AVAILABLE/OFFLINE.

- [ ] **Step 1: Viết test (fail trước).** Dùng Redis giả (`ioredis-mock`, thêm vào devDependency) và `pg` giả.
  - `ingest`:
    - Ping hợp lệ thì gọi GEOADD với `gf:geo:danang` và HSET lat, lng, ts.
    - `status` trong body bị bỏ qua.
    - Ping có `recordedAtMs` cũ hơn `ts` hiện tại thì không đổi lat/lng, nhưng vẫn được đưa vào trail nếu đang có chuyến.
    - Ping cách ping trước 1 km sau 3 giây (1200 km/h) bị tính vào `dropped`.
    - Ping ngoài bbox, hoặc ở Huế khi Huế đang tắt: bị drop.
    - Body có `driverId` khác: dùng `req.user.id`.
    - Tài xế đang có `orderId` thì publish `DriverLocation` vào `gf:rt:order:<orderId>`.
  - `ratelimit`: ping thứ 3 trong cùng 1 giây trả 429. Lô 201 điểm trả 400.
  - `trail`: tài xế có `orderId` ghi trail tối đa một điểm mỗi 15 giây. `purgeOldTrail()` chạy `DELETE … WHERE recorded_at < now() - interval '30 days'`.
  - `route`: `GET /route?from=16.0611,108.2272&to=16.0680,108.2240` trả polyline có từ 2 điểm trở lên.
  - Auth: token customer gọi `/ping` thì 403.
- [ ] **Step 2: Cài đặt.** `presence.js` có hàm `isPresent(hash, now) → ts within 30000`, export để dispatch dùng lại. `index.js` chạy `purgeOldTrail` mỗi 24 giờ và một lần lúc khởi động.
- [ ] **Step 3: Chạy test.** Kỳ vọng: PASS.
- [ ] **Step 4: Commit.** `feat(location-service): GPS ingest with geo index, trail and rate limit`.

### Task 6: dispatch-service

**Files:**
- Create: `apps/dispatch-service/{package.json,Dockerfile,CONTEXT.md}`
- Create: `apps/dispatch-service/src/{index,app,intake,queue,matcher,offers,surge,sweepers,demo,snapshot,order-client,metrics}.js`
- Create: `apps/dispatch-service/src/lua/{claim.lua,reclaim.lua}`
- Test: `apps/dispatch-service/test/{queue,matcher,offers,surge,sweepers,demo,auth}.test.js`

**Interfaces:**
- Consumes: `@foodiego/geo`, `@foodiego/realtime`, `@foodiego/rabbit` (`EventConsumer`, `RabbitMQAdapter`), các API nội bộ của order-service, `isPresent` (chép logic 30 giây, không import chéo app).
- Produces: API dispatch trong "Hợp đồng chung". Ghi `gf:drv.status` (AVAILABLE/BUSY) và `gf:drv.orderId`.
- `order-client.js` export `createOrderClient({baseUrl, token}) → {assign, fail, requeue, flagStuck, getOrder, listSearching}`.

- [ ] **Step 1: Viết test cho hàng đợi** với Redis thật nếu `TEST_REDIS_URL` có giá trị, ngược lại dùng `ioredis-mock`. Lua cần Redis thật, nên test Lua đánh dấu `skip` khi không có Redis.
  - `enqueue(orderId, job)` là idempotent: gọi hai lần vẫn chỉ có một job.
  - `claim('dispatch-1', now, 6)` gán lease tới `now+2000`. Bản thứ hai claim cùng lúc không nhận lại job đó.
  - `reclaimExpired(now+2500)` đưa job về `pending`.
- [ ] **Step 2: Viết test cho matcher.**
  - Bán kính theo thời gian: `radiusFor(startedAt, now)` trả 2 khi đã qua 0 đến 39 giây, 5 khi qua 40 đến 79 giây, 8 khi qua 80 đến 119 giây.
  - Chỉ chọn tài xế `status=AVAILABLE`, có mặt, cùng thành phố, chưa nằm trong `declined`, và khóa `SET NX` thành công.
  - Tài xế đang bị khóa bởi đơn khác thì bỏ qua và chọn người kế tiếp.
- [ ] **Step 3: Viết test cho lời mời** (giả `order-client` và đồng hồ).
  - `createOffer` lấy token qua INCR, ghi `gf:offer:*` và publish `DispatchOffer` có `expiresAtMs=now+15000`.
  - `accept`:
    - Đúng tài xế và còn hạn: gọi `order.assign({driverId, fencingToken})`, đặt `gf:drv.status=BUSY` cùng `orderId`, xóa offer và job.
    - Tài xế khác: 403. Hết hạn: 410. Không có offer: 404.
    - `order.assign` trả 409: mở khóa tài xế, publish `OfferRevoked` và trả 409.
  - `decline` hoặc hết 15 giây: thêm tài xế vào `declined`, xóa `gf:lock:drv`, đưa job về `pending` với due là now.
  - **Đua:** `accept` và `expireOffers` chạy đồng thời trên cùng một offer thì có đúng một bên thắng. Dùng Lua hoặc `WATCH` để xóa offer một cách nguyên tử.
  - Hết 120 giây không có ai nhận: gọi `order.fail({reason:'NO_DRIVER'})` và xóa job.
- [ ] **Step 4: Viết test cho surge và sweeper.**
  - `computeSurge(city)` đếm searching (job của thành phố đó) và available (tài xế AVAILABLE và có mặt). Ghi `gf:surge:<city>` và publish `SurgeUpdated` cả khi kết quả là 1.00.
  - Sweeper:
    - Tài xế BUSY có đơn ở ASSIGNED mà mất ping quá 120 giây: gọi `requeue`.
    - Mất ping quá 10 giây: publish `DriverConnectionLost` một lần.
    - Đơn ở ASSIGNED quá 15 phút: `requeue`.
    - Đơn ở PICKED_UP quá 1 giờ: `flagStuck` và publish `OrderStuck`.
    - Khi đơn kết thúc thì đặt tài xế về AVAILABLE. Nghe `OrderStatusChanged` với `toState` là DELIVERED, CANCELLED hoặc FAILED.
- [ ] **Step 5: Viết test cho demo và auth.**
  - `DEMO_MODE` không bật: `/admin/live/demo/*` trả 404.
  - Tài xế gọi: 403.
  - `kill-dispatcher {instance:'dispatch-2'}` chuyển lệnh sang bản kia qua Redis pub/sub `gf:ctl:dispatch`, và bản đúng instance gọi `exitFn(137)` (inject được).
  - `city {id:'hue',enabled:true}` gọi `cities.setEnabled`.
  - `peak` publish `{cmd:'peak',city,fraction:0.8,orders:150}` vào `gf:ctl:bots`.
  - Snapshot chỉ có các trường tối thiểu, không có `userId`, tên hay số điện thoại.
- [ ] **Step 6: Cài đặt.**
  - **Intake:** `EventConsumer` cho `OrderStatusChanged`. Khi `toState=SEARCHING_DRIVER`, lấy đơn qua `order.getOrder` rồi enqueue. Khi `toState` là trạng thái kết thúc hoặc ASSIGNED, gỡ job.
  - Lúc khởi động, gọi `listSearching()` để enqueue các đơn có thể bị sót.
  - Vòng worker chạy mỗi 200 ms: claim, rồi với mỗi job:
    - nếu đang có offer còn hạn thì gia hạn lease và bỏ qua;
    - ngược lại thì match và tạo offer;
    - không tìm được ai thì đặt due là now+2000.
  - Các vòng định kỳ: reclaim mỗi 500 ms, surge mỗi 3 giây, sweeper mỗi 5 giây (stuck mỗi 30 giây), heartbeat mỗi 1 giây.
  - `/metrics` đếm `dispatch_errors_total{loop}` và `offers_total{result=sent|accepted|declined|expired}`.
- [ ] **Step 7: Chạy `pnpm --filter @foodiego/dispatch-service test`.** Kỳ vọng: PASS.
- [ ] **Step 8: Commit.** `feat(dispatch-service): leased queue, fenced offers, surge, sweepers, demo controls`.

### Task 7: realtime-gateway và chat-review cho xe ôm

**Files:**
- Create: `apps/realtime-gateway/{package.json,Dockerfile,CONTEXT.md}`, `apps/realtime-gateway/src/{index,server}.js`
- Modify: `apps/chat-review-service/src/app.ts` cùng repository liên quan (chấp nhận đơn RIDE, đánh giá `target_type='DRIVER'`)
- Test: `apps/realtime-gateway/test/server.test.js`, `apps/chat-review-service/src/ride.test.ts`

**Interfaces:**
- Consumes: `@foodiego/realtime`, `GET /internal/orders/:id` của order-service.
- Produces: giao thức WebSocket trong "Hợp đồng chung".
- Chat-review:
  - `POST /api/v1/reviews` nhận `{orderId, rating, comment, target:'DRIVER'}` khi đơn là RIDE.
  - `GET /api/v1/reviews/driver/:driverId`.

- [ ] **Step 1: Viết test realtime** với `ws` client thật chạy trên một cổng ngẫu nhiên, Redis giả có pub/sub, và order-client giả.
  - Không có token: đóng với code 4401.
  - Customer có `orderId` không phải đơn của mình: 4403.
  - Customer đúng chủ đơn: nhận được tin publish vào `gf:rt:order:<id>`.
  - Admin có `city=danang`: nhận tin của `gf:rt:city:danang`, không nhận của `hue`.
  - Driver: nhận `gf:rt:driver:<ownId>`, không nhận của tài xế khác.
  - `Origin` không nằm trong `ALLOWED_ORIGINS` (mặc định `http://localhost:8080`): từ chối. Không có header Origin (bot Node): cho qua nếu token hợp lệ.
  - Tin `LocationUpdated` cho admin được gom lô, tối đa 10 lần gửi mỗi giây. Tin gửi đi là `{type:'batch',items:[…]}`.
  - Server ping mỗi 15 giây.
- [ ] **Step 2: Cài đặt realtime-gateway.** Chạy test cho PASS. Commit: `feat(realtime-gateway): authenticated websocket fan-out`.
- [ ] **Step 3: Viết test chat-review.**
  - Đơn RIDE: chat chỉ cho khách và tài xế, merchant nhận 403.
  - Đánh giá tài xế chỉ khách của đơn được gửi, và chỉ sau DELIVERED. Gửi lại lần hai thì 409.

  Cài đặt, chạy `pnpm --filter chat-review-service test` cho PASS. Commit: `feat(chat-review): ride chat and driver ratings`.

### Task 8: web phía khách

**Files:**
- Create: `apps/web/src/customer/pages/RideBookingPage.tsx`, `apps/web/src/shared/components/LiveMap.tsx`, `apps/web/src/shared/components/LatLngPicker.tsx`
- Modify: `apps/web/src/App.tsx` (thêm route `ride`, **chỉ thêm dòng route**), `apps/web/src/customer/pages/{LandingPage,CheckoutPage,OrderDetailPage}.tsx`, `apps/web/src/customer/components/address/*` (hoặc nơi có `AddressForm`), `apps/web/src/shared/order-status.ts`
- Test: `apps/web/src/customer/pages/__tests__/{RideBookingPage,OrderDetailLive}.test.tsx`

**Interfaces:**
- Consumes: `live.api.ts` và `useRealtime` (Task 2).
- Produces:
  - `LiveMap({center, drivers?, markers?, polyline?, onClick?})`, dùng chung cho Task 9.
  - `LatLngPicker({value, onChange})`.

- [ ] **Step 1: Viết test (vitest, mock `live.api`).**
  - `RideBookingPage`:
    - Chọn hai điểm thì gọi `quoteRide` và hiện "4,2 km · 26.000đ". Khi `surgeMultiplier>1` thì hiện huy hiệu "⚡×1,5".
    - Bấm Đặt xe thì gọi `createRide` với `quoteId`.
    - Gặp 409 `QUOTE_EXPIRED` thì hiện giá mới và yêu cầu bấm lại.
  - `OrderDetailLive`: khi `useRealtime` nhận `DriverLocation` thì marker tài xế di chuyển. Khi không kết nối được thì vẫn hỏi lại máy chủ mỗi 5 giây.
  - Checkout hiện phí giao từ `getDeliveryQuote`. Địa chỉ chưa có tọa độ thì hiện nút "Chọn vị trí trên bản đồ".
- [ ] **Step 2: Cài đặt.**
  - Nút "Đặt xe" trên LandingPage.
  - `AddressForm` dùng `LatLngPicker` và gửi `latitude/longitude`.
  - `order-status.ts` thêm nhãn cho RIDE: ASSIGNED là "Tài xế đang tới", PICKED_UP là "Đang chở bạn", DELIVERED là "Đã tới nơi".
  - Chi tiết đơn RIDE có chat và đánh giá tài xế. Dùng `OrderChat` có sẵn, thêm form đánh giá tài xế.
- [ ] **Step 3: Chạy `pnpm --filter web test` và `pnpm --filter web exec tsc --noEmit`.** Kỳ vọng: PASS.
- [ ] **Step 4: Commit.** `feat(web): ride booking, address coordinates, live order tracking`.

### Task 9: web phía tài xế và admin

**Files:**
- Create: `apps/web/src/driver/components/{OnlineToggle,OfferModal,TestDrivePanel}.tsx`, `apps/web/src/driver/hooks/useDriverGps.ts`, `apps/web/src/admin/pages/LiveMapPage.tsx`, `apps/web/src/admin/components/DemoControls.tsx`
- Modify: `apps/web/src/driver/pages/{DriverDashboardPage,DriverActiveDeliveriesPage,DriverOrderDetailPage}.tsx`, `apps/web/src/driver/layouts/*` (bỏ mục "Đơn chờ")
- Delete: `apps/web/src/driver/pages/DriverAvailableOrdersPage.tsx` và route `available`. Route `live` của admin: **chỉ sửa dòng route** trong `App.tsx`. Task 8 cũng sửa `App.tsx`, nên task nào xong sau thì rebase. Hai task chỉ đụng hai dòng khác nhau.
- Test: `apps/web/src/driver/__tests__/{useDriverGps,OfferModal}.test.tsx`, `apps/web/src/admin/__tests__/LiveMapPage.test.tsx`

**Interfaces:**
- Consumes: `live.api.ts`, `useRealtime`, `LiveMap` (Task 8). Nếu Task 8 chưa xong, chỉ import theo chữ ký đã ghi trong Task 8. Test mock `LiveMap`.
- Produces: các trang nêu trên.

- [ ] **Step 1: Viết test.**
  - `useDriverGps` dùng fake timers và `navigator.geolocation` giả:
    - Gửi `ping` mỗi 3000 ms.
    - Khi `ping` lỗi mạng thì đưa điểm vào hàng chờ. Có mạng lại thì gửi một lần `{pings:[…]}` theo đúng thứ tự, tối đa 200 điểm, và bỏ bớt điểm cũ nhất khi tràn.
  - `OfferModal`:
    - Đếm ngược từ `expiresAtMs`. Bấm Nhận thì gọi `acceptOffer`, bấm Từ chối thì gọi `declineOffer`.
    - Hết giờ thì tự đóng.
    - Khi mount, gọi `currentOffer()` để hiện lại lời mời đang treo sau khi tải lại trang.
  - `TestDrivePanel` chỉ hiện khi `VITE_DEMO_MODE=true`. Chọn đích thì gọi `getRoute` và gửi `ping` theo polyline mỗi 3 giây.
  - `LiveMapPage`:
    - Chấm màu theo trạng thái tài xế (xanh, cam, xám). Thanh trên cùng hiện hệ số tăng giá và tình trạng của dispatch-1 và dispatch-2.
    - Nút "Giờ cao điểm" gọi `demo('peak',{city})`.
    - Danh sách đơn `stuck` có hai nút gọi `adminResolve`.
- [ ] **Step 2: Cài đặt.**
  - Dashboard tài xế có `OnlineToggle`, khi online thì dùng `useDriverGps`.
  - `OfferModal` gắn ở layout tài xế, nhận tin từ `useRealtime`.
  - Màn hình chuyến đang chạy có bản đồ và hai nút gọi `driverStatus`. Chữ trên nút theo `serviceType`: FOOD là "Đã lấy hàng" và "Đã giao", RIDE là "Đã đón khách" và "Đã trả khách". Có dòng "Thu tiền mặt: …đ".
  - Admin LiveMapPage nhận snapshot ban đầu từ `liveSnapshot`, sau đó cập nhật qua `useRealtime({city})`.
- [ ] **Step 3: Chạy test web và `tsc --noEmit`.** Kỳ vọng: PASS.
- [ ] **Step 4: Commit.** `feat(web): driver online, offers, test drive; admin live map and demo controls`.

---

## Đợt C: ghép nối (sau đợt B)

### Task 10: gateway, docker-compose, demo:reset

**Files:**
- Modify: `apps/gateway/src/app.js`, `apps/gateway/src/security.js` (nếu danh sách public routes nằm ở đó), `apps/gateway/src/__tests__/gateway.test.js`
- Modify: `docker-compose.yml`, `.env.example`, `apps/web/Dockerfile` hoặc `apps/web/.env*` (`VITE_REALTIME_URL`, `VITE_DEMO_MODE`), `package.json` gốc (script `demo:reset` thêm bước chép sim-accounts nếu cần)
- Test: `apps/gateway/src/__tests__/live-routes.test.js`

**Interfaces:**
- Consumes: cổng và đường dẫn trong "Hợp đồng chung".

- [ ] **Step 1: Viết test gateway (fail trước).**
  - `/api/v1/location/ping` proxy tới location, `/api/v1/dispatch/*` và `/api/v1/admin/live/*` proxy tới dispatch, `/api/v1/rides*` proxy tới order.
  - 300 request `/api/v1/location/ping` liên tiếp từ cùng một IP với 300 token khác nhau không bị 429, nghĩa là `/location*` được miễn giới hạn theo IP.
  - Giới hạn đăng nhập cho phép 400 lần mỗi phút qua biến `AUTH_RATE_LIMIT_MAX`, mặc định 400.
- [ ] **Step 2: Cài đặt gateway.** Chạy `pnpm --filter gateway test`. Kỳ vọng: PASS.
- [ ] **Step 3: Sửa `docker-compose.yml`.**
  - Thêm `location-service`, `dispatch-1` (cổng 3008), `dispatch-2` (không mở cổng), `realtime-gateway` (3009) và `driver-bot`.
  - Mọi dịch vụ mới đặt `restart: unless-stopped`.
  - Gateway nhận thêm env `LOCATION_SERVICE_URL=http://location-service:3007`, `DISPATCH_SERVICE_URL=http://dispatch-1:3008`. Muốn cân tải sang cả hai thì đặt alias mạng `dispatch` cho cả hai container rồi trỏ `http://dispatch:3008`.
  - Bind-mount `./config:/app/config` cho location, dispatch ×2 và driver-bot.
  - Bind-mount `./scripts/demo/data/v1/sim-accounts.json` cho driver-bot.
  - Đặt `DEMO_MODE=true`. Container `driver-bot` chạy mặc định với `BOTS_DANANG=0` và `BOTS_HUE=0`. Admin thêm bot bằng nút `bots`.
  - Web nhận build arg `VITE_REALTIME_URL=ws://localhost:3009` và `VITE_DEMO_MODE=true`.
  - Cả order-service và location-service đều nhận `CITIES_FILE`.
- [ ] **Step 4: Chạy `docker compose config -q`.** Kỳ vọng: exit 0.
- [ ] **Step 5: Commit.** `feat(gateway,compose): wire live services`.

### Task 11: test e2e cho luồng mới

**Files:**
- Create: `tests/e2e/api/{09-cod-food-dispatch,10-ride,11-surge-hue,12-offline-replay,13-no-double-assign,14-live-authz}.test.mjs`, `tests/e2e/destructive/03-dispatcher-failover.test.mjs`, `tests/e2e/helpers/live.mjs`, `tests/e2e/browser/04-ride-real-driver.spec.ts`
- Modify: `tests/e2e/helpers/fixtures.mjs` cùng các test cũ đang dùng luồng tự nhận, để đổi sang mời nhận. Bổ sung `tests/e2e/helpers/config.mjs` với `LOCATION_URL`, `DISPATCH_URL`, `REALTIME_URL`.

**Interfaces:**
- `helpers/live.mjs` export:
  - `setBots(adminToken, city, n)`
  - `driverOnlineAt(driverToken, lat, lng)`: gọi online rồi ping.
  - `waitForOffer(driverToken, orderId, timeoutMs)`: poll `offers/current`.
  - `acceptOffer`
  - `waitStatus(orderId, status, token, timeoutMs)`
  - `wsCollect(url, ms)`

- [ ] **Step 1: Viết các test** theo spec mục 8 và 8c. Mỗi test bắt đầu bằng `setBots(city,0)`, trừ `13` và `03`.
  - `09`: customer1 đặt đơn đồ ăn tiền mặt, merchant nhận. driver1 online tại tọa độ quán (ping qua API) và nhận lời mời trong 20 giây. Đơn đi tới DELIVERED. Có dòng `payments` cash CAPTURED (đọc qua `GET /payments/:orderId`). Không có `PaymentRequested`.
  - `10`: quote, create, mời, nhận, PICKED_UP, DELIVERED, rồi đánh giá tài xế. Một chuyến khác bị hủy ở ASSIGNED.
  - `11`: `demo/peak danang` làm `gf:surge` (qua snapshot) lớn hơn 1,25 trong vòng 15 giây. `peak-end` đưa về 1,00 trong vòng 60 giây. Bật Huế thì quote ở Huế được 200, đơn Huế được mời một tài xế Huế, và snapshot `danang` không chứa đơn đó.
  - `12`: tài xế đang chạy chuyến ở PICKED_UP ngừng ping 45 giây, rồi gửi lô 15 điểm. Lô được nhận (`accepted ≥ 14`), đơn vẫn ở PICKED_UP. Kênh admin nhận được `DriverConnectionLost` trước đó.
  - `13`: bật bot, bắn 100 đơn. Sau 120 giây, không có `driver_id` nào xuất hiện ở hai đơn đang hoạt động cùng lúc. Kiểm qua `GET /admin/orders`.
  - `14`: ba điểm bảo mật ở spec mục 8b:
    - driver2 gọi `driver-status` trên đơn của driver1: 403.
    - Body ping có `driverId` khác: vị trí vẫn ghi cho người gửi.
    - WebSocket không token: 4401. Customer dùng `orderId` của người khác: 4403. Snapshot bằng token driver: 403.
  - `03`: bật bot, bắn 60 đơn rồi `kill-dispatcher dispatch-1`. Trong vòng 10 giây, `dispatch-2` có `reclaim` tăng (đọc `/metrics` qua `docker exec` hoặc snapshot). Trong vòng 60 giây, mọi đơn ở ASSIGNED hoặc ở trạng thái kết thúc, và không đơn nào bị gán trùng.
  - Browser `04`: hai context, khách và driver1 (Lái thử). Khách đặt xe ôm, tài xế bấm Nhận trong modal, rồi đi qua hai nút cho tới DELIVERED.
- [ ] **Step 2: Kiểm tra tĩnh.** `node --check` cho các file `.mjs` mới và `playwright test --list`. Kỳ vọng: exit 0. Test chạy thật nằm ở Task 12.
- [ ] **Step 3: Commit.** `test(e2e): live dispatch, rides, surge, offline, failover, authz`.


### Task 13: Prometheus và Grafana

**Files:**
- Modify: `docker-compose.yml` (bật `prometheus` và `grafana`, đổi cổng host nếu đụng)
- Modify: `infrastructure/prometheus/prometheus.yml` hoặc vị trí config hiện có
- Create: `infrastructure/grafana/dashboards/gofood-live.json`, cùng provisioning datasource và dashboard nếu chưa có

**Interfaces:**
- Consumes: `/metrics` của location (`location_pings_total{result}`, `drivers_online{city}`), dispatch (`dispatch_errors_total{loop}`, `offers_total{result}`, `dispatch_reclaims_total`, `surge_multiplier{city}`, `dispatch_queue_depth{city}`), realtime (`ws_clients{role}`, `ws_messages_total`), order-service (`orders_status_total{to,service_type}`). Các task 4 đến 7 phải xuất đúng những tên metric này.

- [ ] **Step 1:** Prometheus scrape gateway, order, location, dispatch-1, dispatch-2 và realtime mỗi 5 giây.
- [ ] **Step 2:** Dashboard có các panel: tài xế online theo thành phố, ping mỗi giây, lời mời theo kết quả, hệ số tăng giá, độ dài hàng đợi, lỗi và số lần reclaim của dispatch, số kết nối WebSocket, đơn theo trạng thái.
- [ ] **Step 3:** Chạy `docker compose config -q` rồi commit với message `feat(observability): prometheus scrape and GoFood Live dashboard`.

### Task 14: VNPay sandbox thay cổng giả lập

**Files:**
- Create: `apps/payment-service/src/providers/vnpay.provider.js`, cùng test
- Modify: luồng tạo thanh toán của payment-service, `CheckoutPage.tsx`, route return `/payment/vnpay-return` trên web

**Interfaces:**
- `createPaymentUrl({orderId, amount, ipAddr, returnUrl}) → url`: ký HMAC-SHA512, sắp xếp tham số theo thứ tự chữ cái, `vnp_Version=2.1.0`, `vnp_Command=pay`, `vnp_CurrCode=VND`, `vnp_Amount=amount*100`.
- `verifyReturn(query) → {ok, orderId, responseCode}`.
- `queryTransaction(orderId) → status`.
- Khi có đủ `VNP_TMN_CODE` và `VNP_HASH_SECRET`: thẻ đi qua VNPay, kết quả xác nhận thì phát `PaymentAuthorized`. Khi thiếu khóa: web ẩn lựa chọn thẻ và ví, và mock gateway bị tắt hẳn ở production.

- [ ] **Step 1:** Viết test. Chữ ký dùng vector tính bằng Node crypto với secret thử. Return có chữ ký sai thì `ok:false`. Mã phản hồi `00` thì phát `PaymentAuthorized`.
- [ ] **Step 2:** Cài đặt, chạy test, rồi commit với message `feat(payment): VNPay sandbox provider`.

### Task 12: dựng stack và chạy toàn bộ (main Claude điều phối, cần Docker Desktop)

- [ ] **Step 1:** Chạy `docker compose up -d --build` rồi `pnpm demo:reset`. Kỳ vọng: mọi container healthy. `GET :3000/health` và `:3007/:3008/:3009 /health` đều 200.
- [ ] **Step 2: Chạy toàn bộ test.**
  - Unit: `pnpm -r test`. Kỳ vọng: PASS hết.
  - API: `node --test --test-concurrency=1 tests/e2e/api/*.test.mjs`. Kỳ vọng: PASS hết, gồm 114 test cũ đã sửa và test mới.
  - Destructive: `node --test --test-concurrency=1 tests/e2e/destructive/*.test.mjs`. Kỳ vọng: PASS.
  - Browser: `PW_CHANNEL=chrome pnpm --filter web exec playwright test -c ../../tests/e2e/playwright.config.ts`. Kỳ vọng: PASS.
- [ ] **Step 3: Demo thủ công** theo spec mục 1, các bước 1 đến 4.
  - Xem bản đồ admin trong 2 phút và kiểm bằng mắt không có bot nào ở trên biển.
  - Ghi kết quả vào `docs/v2-integration-status.md` (mục mới "Live dispatch").
- [ ] **Step 4: Commit.** `docs: live dispatch status and test results`.

## Thứ tự chạy và review
1. Đợt A: Task 1 và Task 2 song song (Sonnet medium).
2. Đợt B: Task 3 đến Task 9 song song (Sonnet medium). Sau mỗi task, main Claude xem nhanh diff và test.
3. Đợt C: Task 10, 11, 13, 14 song song, sau đó Task 12.
4. Một Sonnet (low) review toàn nhánh so với spec, plan và Review Focus.
5. Main Claude review cuối, sửa lỗi, rồi chạy lại Task 12, Step 2.
