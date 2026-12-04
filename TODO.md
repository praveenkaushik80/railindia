# RailIndia — delivery checklist

- [x] **Interactive station map.** Leaflet map on a muted OpenStreetMap basemap, every station a
  dot, hover tooltip with travel time, left-click sets the starting station, right-click sets the
  destination.
- [x] **Isochrone colouring.** From the chosen origin each reachable station is coloured by travel
  time in hour bands up to 36 hours, with legend, hours slider filtering the dots, and a count of
  reachable stations.
- [x] **Station comboboxes.** Origin and destination autocomplete ranked by exact code, name prefix,
  code prefix, word match then substring, keyboard navigation, and the rule that start and
  destination must differ.
- [x] **Fastest-journey planner.** For the chosen travel date it follows the clock and the running-day
  calendar, waits for each connection with at least 30 minutes to change, and shows total time,
  each leg (train number, name, times, running days), change points and waiting times. If nothing
  leaves on the date, the next journey is shown with a notice.
- [x] **Direct-train list.** Departure and arrival clock times with next-day markers, duration and
  running days; trains running on the travel date first, the rest folded under a disclosure.
- [x] **Route drawing.** Each journey leg traced as a coloured polyline along its real stop sequence,
  with the map view fitted clear of the open panels.
- [x] **Booking help.** IRCTC search link plus a "Copy details" button with train number, station codes
  and date; EMU/MEMU/DEMU numbers starting 6 or 7 show the unreserved-ticket note instead.
- [x] **Shareable URL hashes.** `#NDLS`, `#NDLS/MMCT` and `#NDLS/MMCT/2026-12-05` restore origin,
  destination and travel date on load.
- [x] **JSON API.** `/api/stations`, `/api/times`, `/api/journey`, `/api/direct` and `/health` served
  from the preloaded GTFS-derived network by the Node backend.
- [x] **AI chat assistant.** "Ask RailIndia" answers with the platform's built-in LLM — no visitor API
  key — using server-side tools (find_stations, direct_trains, fastest_journey, reachable_within)
  that are backed by the same timetable, streaming the answer and updating the map.
- [x] **Deployment.** Dockerfile, `features.server`, `deploy.healthPath = /health`, dev command
  declared on the runtime port.
- [x] **Landing page.** `/` introduces the map, journey planner and assistant with real
  screenshots of the running app, live station and train counts from `/api/stations`, the colour
  scale, data notes and links into `/map`, `/map?chat=1` and example questions.
- [x] **FAQ and footer.** The landing page answers the common questions (accuracy, feed age,
  colours, booking, no API key, privacy, phone use) in an expandable list, and ends in a footer
  with explore, data-source and contact links (contact addresses are placeholders to replace).
  Checked at 390px and 1280px.

- [x] **Chronotrains-style map.** The map page is now a full-bleed map under a single top bar
  (from, to, date, language), a row of ≤1 h … ≤36 h chips and a "Maximum travel time" slider.
  Travel time is painted as a smooth warm surface (`public/isochrone.js`, canvas, YlOrRd ramp,
  multiply blend) instead of coloured dots; the stations stay as faint dots on top, and a legend
  card bottom-left carries the scale, the reachable-station count and the data note.
- [x] **English and Hindi.** `public/i18n.js` holds both dictionaries and the `data-i18n*` helpers;
  the switcher in the map top bar and the landing page header (and footer) persists the choice in
  `localStorage`, `?lang=hi` forces it, and the AI assistant is told to answer in Hindi when the
  page is in Hindi. Counts and dates follow the locale.
- [x] **Landing page rebuilt in the Aleria layout.** Following aleria.ai: a dark announcement
  strip, a sticky header, a three-part hero (copy, screenshot, numbered 01–04 index), a stepped
  walkthrough with a sticky rail that marks the step you are reading and two big figures per step,
  a "what people do with a map like this" card grid, a "find your way in" grid, and a dark footer
  with a statement line. Both languages, checked at 390px and 1440px.
- [x] **AI/ML showcase at `/insights`.** A demand forecast for any route with five models scored
  against each other (seasonal naive, Theta, Holt-Winters, ridge on calendar features, and a
  patch-retrieval stand-in for a time-series foundation model), using the metric set from the
  Grid Dynamics TSFM comparison; plus a logistic-regression model that turns a waitlist number
  into a chance of confirmation, with its contributions, its break-even position and a held-out
  classification report. English and Hindi, checked at 390px and 1440px.
- [x] **The booking model now runs on measured data.** PNR Predict's public waitlist-confirmation
  dataset (5,952 PNRs read before and after chart preparation, CC BY 4.0) is cached in `data/` and
  fitted with two binomial logistic regressions, cross-validated against the cells themselves. The
  page shows the measured cell next to the fitted estimate, and `tools/collect-availability.js`
  plus `tools/build-training-set.js` scaffold a longitudinal collector for your own data.
- [x] **Audit with tests.** `npm test` runs 58 checks with Node's own runner (no dependencies):
  timetable helpers, forecasters, booking model, foundation-model benchmark, every HTTP endpoint
  including its error paths, English/Hindi parity and the data tools on fixtures. Fixes found on
  the way: an unknown waiting-list quota was silently treated as GNWL (now a 400), models that
  were worse than the baseline showed their gap without a sign (now `+x%`), unhandled errors
  inside a request could leave it hanging (now a 500), the server could not be imported without
  listening (now it listens only when run directly), the observations directory of the collector
  tools was not configurable (now `OBSERVATIONS_DIR`), and the chat model id was hard-coded
  (now `RAILINDIA_CHAT_MODEL`; the catalog lists the default as retired).
- [x] **Time-series foundation models on the PNR Predict data.** `lib/tsfm.js` adds the LLMTime
  zero-shot forecaster (the platform language model continuing the series as digits, scored on
  the same folds as the leaderboard, `/api/forecast/llm`) and a chart-approach trajectory
  benchmark on the PNR Predict table (59 series, six forecasters leave-one-series-out, with
  inside-CI and direction scores, `/api/booking/trajectory`), shown in a new panel on `/insights`
  with a per-series chart. `tools/export-trajectories.js` writes the same split as CSV for
  Chronos/TimesFM/TTM runs offline. English and Hindi.
- [x] **A suggestion box instead of placeholder contact addresses.** The footer's `hello@railindia.example`
  links are gone; in their place is a small box with an optional email address and a suggestion,
  posted to `/api/feedback` (4–2,000 characters, address checked, honeypot field, five per visitor
  per ten minutes). Each suggestion is stored as one JSON object in the project's durable storage
  under `private/feedback/v1/`, which the platform never serves to the web, falling back to
  `data/feedback.jsonl` when the app runs without platform credentials. They are read back with
  `node tools/read-feedback.js`, or over `GET /api/feedback`, which exists only when
  `RAILINDIA_ADMIN_TOKEN` is set. English and Hindi, and the footer no longer claims that nothing
  is kept about you.
- [x] **A weekly digest of new suggestions, grouped by theme.** `tools/summarize-feedback.js`
  reads the suggestions from the last seven days and groups them with the platform language model
  (English and Hindi), with a keyword grouping as the fallback and as repair for anything the model
  leaves out, so no suggestion is lost. Each theme carries a priority, the change it asks for and
  the suggestions behind it; the header lists the addresses waiting for a reply. A Manus schedule
  runs it every Monday morning and reports the digest in this task.
- [x] **A visible confirmation and a captcha on the suggestion box.** A stored suggestion replaces
  the form with a green panel that says it arrived, with a "Send another" button that brings the
  empty form back. Before anything is stored the sender must solve a small sum: `lib/captcha.js`
  issues it from `GET /api/feedback/challenge` as `{question, token, expires}`, where the token is
  HMAC-signed and carries only a nonce, the expiry and a hash of the answer. A missing, tampered,
  expired, replayed or wrong answer is refused with 400 `{"error":"captcha"}`; a token lasts ten
  minutes and posts one suggestion. That sits alongside the honeypot field and the limit of five
  posts per visitor per ten minutes, which answers 429 `tooMany`. English and Hindi, covered by
  `test/captcha.test.js` and the HTTP tests, with `tools/smoke-feedback.sh` for the live flow.
- [x] **Suggestions can be withdrawn.** `node tools/delete-feedback.js <seq…>` takes a suggestion
  out of the store, so test posts never reach the weekly digest. Because the runtime storage API
  cannot delete an object, and an overwritten one keeps serving its old bytes from the CDN, the
  withdrawal is a marker under `private/feedback/v1/removals/`; every reader skips those numbers
  and the numbering carries on. The four test entries left during development were removed this
  way, so the first digest starts empty.
- [x] **A pretrained time-series model that runs on a CPU.** The MicroLLM lab checkpoints
  (SmolLM2 135M/360M, GPT-2 124M, MiniMind2 Small) were put through the LLMTime recipe on the
  trajectory split with `tools/micro-llm-trajectories.py`: all four came out worse than carrying
  the last value forward (MASE 1.15–1.77), with most of GPT-2's and MiniMind2's answers holding
  no usable number, so none of them is used. A real foundation model does the job instead:
  `tools/chronos-trajectories.py` runs Chronos-Bolt tiny (9M parameters) on a plain CPU in about
  a second for all 59 series, scoring MAE 10.5 pp, MASE 0.84 and 67% inside the published CI —
  third on the leaderboard, ahead of patch retrieval and the cloud language model.
  `tools/score-external-trajectories.js --save` stores such a run in `data/offline-forecasts.json`,
  and `lib/tsfm.js` scores it on `/insights` with the same code and weights as every other row,
  tagged as an offline run with its model, size and date. English and Hindi.
- [x] **Model comparison page at `/compare`.** One table for every forecaster ever scored on the
  waitlist trajectory split — MAE in percentage points, RMSE, MASE against persistence, how often
  the truth lands inside the published confidence interval, direction accuracy, CPU milliseconds
  per series and parameter count — with the in-app models timed live on each request and the
  stored CPU runs reporting the time measured when they ran. Two hand-drawn canvas charts show
  error against CPU time on a log scale and scaled error against the baseline at 1, and a third
  panel shows how often each text model actually produced a readable number. The five runs that
  lost to persistence (Chronos-Bolt small, GPT-2 124M, SmolLM2 135M/360M, MiniMind2-Small) are
  kept as comparison-only rows so the negative result stays visible without polluting the
  leaderboard. `GET /api/compare`, English and Hindi.
- [x] **RailIndia as an MCP server at `/mcp`.** The assistant's four timetable tools
  (`find_stations`, `direct_trains`, `fastest_journey`, `reachable_within`) and the waitlist
  model (`booking_chance`) are offered to Claude, ChatGPT, Cursor and other MCP clients over the
  Streamable HTTP transport, stateless and dependency-free in `lib/mcp.js`. The tool definitions
  are shared with `lib/chat.js`, every tool is read-only, journey and reach answers carry a map
  link, and the server's instructions tell clients what RailIndia cannot do (live status, fares,
  booking). Checked with the official MCP TypeScript SDK client, the MCP Inspector CLI and a
  model-driven agent over public HTTPS; `test/mcp.test.js` covers the protocol, every tool,
  error paths, batches and the origin check.
