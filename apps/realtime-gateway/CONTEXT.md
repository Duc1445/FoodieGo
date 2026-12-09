# realtime-gateway (:3009)

WebSocket fan-out from Redis pub/sub. `GET /ws[?city=][&orderId=]`, JWT via `new WebSocket(url, ['bearer', jwt])` (Sec-WebSocket-Protocol; never in the URL).

- No/invalid token: close 4401. Wrong owner or role: 4403. Missing city/orderId: 4400.
- admin: `gf:rt:city:<city>`; `LocationUpdated` is batched (`{type:'batch',items}`, 10 sends/s); `DispatcherStatus` every 2 s from `gf:dispatch:hb:*`.
- driver: `gf:rt:driver:<id>`. customer: `gf:rt:order:<id>` after `GET /internal/orders/:id` confirms the owner.
- Origin allow-list (`ALLOWED_ORIGINS`, default `http://localhost:8080`); no Origin header (bots) is allowed.
- Server pings every 15 s and drops sockets that miss a pong. `GET /health`, `GET /metrics` (`ws_clients{role}`, `ws_messages_total`).
