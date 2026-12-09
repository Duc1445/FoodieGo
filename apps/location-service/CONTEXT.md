# Context for apps/location-service

Port 3007. Ingests driver GPS (single ping or replay batch up to 200), keeps latest-wins position in Redis (`gf:geo:<city>`, `gf:drv:<id>`), rate-limits 2 requests/s per driver, publishes `LocationUpdated` (city channel) and `DriverLocation` (order channel when the driver has an order), samples `driver_trail` every 15 s while on a trip and purges rows older than 30 days daily. `status` is never taken from clients; it is only set to AVAILABLE/OFFLINE by online/offline when the driver has no `orderId`. `presence.js` exports `isPresent` for dispatch.
