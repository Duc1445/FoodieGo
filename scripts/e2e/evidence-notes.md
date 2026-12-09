## How this evidence was produced

- Stack: `docker compose` (all services except sonarqube), `pnpm demo:reset` before every flow (the fixture re-seeds Postgres, flushes the dispatch keys in Redis and restarts driver-bot), one Playwright spec per flow in `tests/e2e/evidence/`, one worker, headless Chromium, 1366x800.
- Every browser context ("actor": customer, merchant, driver, admin, grafana) is recorded separately: `video.webm` is the first actor (`main`), the others are `video-<actor>.webm`, with matching `trace*.zip` (open with `npx playwright show-trace`). Screenshots are full-page and numbered in the order they were taken (`NN-[actor-]step.png`).
- **Map tiles and food photos are blank/grey in the screenshots.** The sandbox that ran the suite has no route to openstreetmap.org, picsum.photos or unsplash.com, so the specs abort those requests. Markers, polylines and bot dots are real and drawn on the grey background.
- Prices show as `$450.00` on the order pages: that is the existing web formatting for these pages, not something this run changed.
- The sandbox cannot build `apk` / `npm` layers without a proxy, so the images were built from patched copies of the Dockerfiles (same sources, base image with the proxy CA, `network: host`). This only changes how the images were built, not the code inside them. The web bundle was rebuilt the same way and copied into the running nginx container (`docker cp`) after Docker Hub rate-limited a rebuild.
- Flow 9 accelerates time: after the driver picks up, the spec rewrites `phaseAtMs` of the driver hash in Redis to 61 minutes ago. The real `sweepStuck` pass in dispatch-service then flags the order and publishes `OrderStuck`; nothing else is faked.
- Flow 7 simulates the dead zone of a human driver by not sending anything for 45 s and then POSTing a 15-point batch. For bots it uses the admin "Vùng mất sóng" button (20 bots, 45 s).
- Flow 8 sets `restart=no` on dispatch-1 for the duration of the flow, so the dashboard can show it dead; it is started again afterwards.
- Flow 10 renders the real gateway responses in a table. Rows are green when the status matches the expected code.
