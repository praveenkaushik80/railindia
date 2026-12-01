# RailIndia

A Chronotrains-style map for India: pick a station and see every station you can reach by train,
coloured by travel time. Add a destination and a travel date to get the fastest real journey and
every direct train, or ask the built-in assistant in plain English.

Built on Manus: a zero-dependency Node server with no runtime packages, published as a container.

## Run locally

```bash
npm start
```

Open http://localhost:3000 for the landing page; the app itself is at `/map`.
Add `#HWH` to start from another station, `#NDLS/MMCT` to also show a
journey to a destination, or `#NDLS/MMCT/2026-12-05` for a travel date. `/map?chat=1` opens the assistant panel and
`/map?ask=...` asks a question straight away.

## Tests

```bash
npm test            # node --test, no dependencies; ~10 s
npm run test:offline  # the same without the language-model calls
```

`test/models.test.js` covers the timetable helpers, the demand forecasters (shape, determinism,
metric arithmetic, leaderboard ordering) and the booking model (monotone in the WL number, berth
never above travel, no-RAC classes, observed-cell lookup, input validation, cross-validated
quality floors). `test/tsfm.test.js` covers the LLMTime encoding and the chart-approach
benchmark, and runs the language model when it is configured. `test/http.test.js` boots the
server on a random port and exercises every endpoint, including the 400/404/405/503 paths and
path traversal. `test/i18n-tools.test.js` checks English/Hindi parity (keys, placeholders,
markup), that every key the pages use exists, and the collector, training-set builder and
trajectory exporter on fixture readings.
`test/feedback.test.js` and `test/captcha.test.js` cover suggestion validation, the rate limit
and the signed arithmetic challenge (expiry, single use, tampering, wrong answers).

## Project structure

| Path | Responsibility |
| --- | --- |
| `server.js` | HTTP routing, JSON API, chat endpoint and static files |
| `lib/network.js` | The timetable in memory plus every search over it (map times, journeys, direct trains, station lookup) |
| `lib/chat.js` | The assistant: prompt, tools, the model loop and its server-sent event stream |
| `lib/demand.js`, `lib/booking.js`, `lib/tsfm.js` | Demand forecasters and backtest; booking model on the PNR Predict data; foundation-model forecasting (LLM zero-shot and the trajectory benchmark) |
| `lib/feedback.js` | The footer suggestion box: validation, rate limit and durable storage |
| `lib/captcha.js` | The signed single-use arithmetic challenge that guards the suggestion box |
| `public/index.html` | Landing page: what the map, journey planner and assistant do, with screenshots |
| `public/map.html` | Map, panels and all map/journey rendering |
| `public/insights.html` | The models page: forecast, leaderboard, booking chance, trajectory benchmark, method |
| `public/shots/*.png` | Screenshots of the running app used by the landing page |
| `public/chat.js` | Chat UI: posts to `/api/chat` and renders the stream |
| `data/network.json.gz` | The built timetable network |
| `data/waitlist-confirmation-rates.csv`, `data/trajectories.csv` | PNR Predict dataset (CC BY 4.0) and its chart-approach series exported for offline TSFM runs |
| `scripts/build-network.js` | Rebuilds that file from the GTFS feed |
| `tools/` | Availability collector, training-set builder, trajectory exporter, i18n key sync |
| `test/` | The test suite (`npm test`) |

## Data

- Timetable: the community Indian Railways GTFS feed by P. Radha Krishna
  ([Neo2308/indianrailways-gtfs](https://github.com/Neo2308/indianrailways-gtfs)), fetched from NTES
  around Nov 2025, as packaged by [reclaimchennai/India_GTFS](https://github.com/reclaimchennai/India_GTFS)
  (`india/indian-railways.zip`). It is not official Indian Railways data, and **no licence is stated**,
  so check with the author before any commercial use.
- `npm run build-data` downloads the latest feed and rebuilds `data/network.json.gz`. Special trains
  (numbers starting with 0, or "SPL") whose calendar has already ended are left out. Regular trains are
  always kept, because some carry a seasonal window that has lapsed although the train still runs.
  Rebuild after each feed update. The feed misses some trains (e.g. Vande Bharat 22439 New Delhi–Katra).

## Licence

The code is MIT licensed — see [LICENSE](LICENSE). The bundled data is not ours to relicense:
the timetable comes from a community GTFS feed with no stated licence, and the waitlist
outcomes come from PNR Predict under CC BY 4.0, which requires attribution. What applies to
each file, and to the map tiles and the runtime model endpoint, is set out in
[DATA-LICENSES.md](DATA-LICENSES.md).

## Suggestions from the footer

The footer carries a small box: an optional email address and a suggestion. `POST /api/feedback`
validates it (4–2,000 characters, a plausible address, a honeypot field, five per visitor per ten
minutes) and stores it as one small JSON object per suggestion.
When a suggestion is stored the form is replaced by a green panel that says so, with a
"Send another" button that brings the empty form back.

### Keeping bots out

Three cheap checks sit in front of the store: a honeypot field no person can see, a limit of five
posts per visitor per ten minutes (HTTP 429 `tooMany`), and a small sum the sender has to solve.
`GET /api/feedback/challenge` returns `{question:"7 + 5", token, expires}`. The token is an
HMAC-signed payload holding only a nonce, the expiry and a hash of the answer, so the answer
cannot be read out of it and the server remembers nothing between the two requests. A suggestion
must carry `captchaToken` and `captchaAnswer`; anything else is refused with 400
`{"error":"captcha"}` before validation. A token lasts ten minutes and posts one suggestion:
replaying it fails with reason `already used`. The page fetches a challenge when the box is first
focused and a fresh one after every attempt. `tools/smoke-feedback.sh [base-url]` walks the whole
flow (correct answer, replay, wrong answer, no captcha, rate limit) against a running server.

Nothing is written to the container filesystem, which is temporary. Each suggestion goes to the
project's durable object storage under `private/feedback/v1/000001.json`, a prefix the platform
gateway never serves to the web. Without platform credentials — a plain `node server.js`, or the
test suite — the same records are appended to `data/feedback.jsonl` instead.

Read them back from a terminal:

```bash
node tools/read-feedback.js           # newest first
node tools/read-feedback.js --json
```

There is also `GET /api/feedback`, which returns the same list as JSON. It exists **only** when
`RAILINDIA_ADMIN_TOKEN` is set in the environment (otherwise the route answers 404) and needs that
token as `?token=` or an `X-Admin-Token` header.

Remove one by its number:

```bash
node tools/delete-feedback.js 3 4        # asks first
node tools/delete-feedback.js 3 4 --yes
```

The runtime storage API can write an object but not delete one, and an overwritten object keeps
serving its old bytes from the CDN for a while, so a withdrawn suggestion is recorded as a small
marker under `private/feedback/v1/removals/`. Everything that reads suggestions — the digest,
`tools/read-feedback.js`, `GET /api/feedback` — leaves those numbers out, and numbering carries
on unchanged. The original object itself is erased only by deleting it in the Dashboard under
File Storage. With the local JSONL file the line is overwritten in place instead.

### Weekly digest

`tools/summarize-feedback.js` turns the week's suggestions into a short report grouped by theme:

```bash
node tools/summarize-feedback.js                 # the last 7 days, as Markdown
node tools/summarize-feedback.js --days 30 --out reports/november.md
node tools/summarize-feedback.js --json
node tools/summarize-feedback.js --no-llm        # keyword grouping only
```

Themes come from the platform language model (`RAILINDIA_SUMMARY_MODEL`, `gpt-6-luna` by default),
which reads English and Hindi alike. Its answer is never trusted with the bookkeeping: unknown
numbers are dropped, duplicates keep their first theme, and anything it leaves out is grouped by
keyword, so no suggestion can fall out of the digest. If the model is unreachable the whole
grouping falls back to keywords and the report says so. Each theme carries a priority, the change
it asks for and the suggestions behind it, and the header lists the addresses expecting a reply.

## Ask RailIndia

The chat panel runs on the platform's built-in AI, so visitors need no API key of their own.
The conversation loop lives on the server (`lib/chat.js`): the model calls `find_stations`,
`direct_trains`, `fastest_journey` and `reachable_within`, which read the same in-memory timetable as
the API. The answer is streamed back as server-sent events, together with tool activity and map
actions, so `fastest_journey` and `reachable_within` also move the map. The browser keeps only the
plain question-and-answer history; nothing is stored on the server. The model id is read from
`RAILINDIA_CHAT_MODEL` (default `claude-sonnet-4-6`, which the platform catalog now lists as
retired and aliases to a current model; set the variable to move to a listed id). The zero-shot
forecaster uses `RAILINDIA_TSFM_MODEL` (default `gemini-3.5-flash-lite`, the cheapest and
fastest listed model, which is what a digits-only continuation needs).

## How it works

- `GET /api/times?from=NDLS` runs a shortest-path search: each leg is the fastest scheduled ride
  between two stops of one train, and every change of train adds 30 minutes. Real waiting time for
  connections and running days aren't modelled, so multi-change journeys are optimistic.
- `GET /api/journey?from=NDLS&to=MMCT&date=2026-11-28` finds the shortest real journey leaving on the
  travel date (default: today in India): it uses only trains running on the days involved, waits for
  each train's next departure, needs at least 30 minutes to change, tries a start at every hour of the
  day and keeps the shortest (up to 4 days). If nothing leaves that day it returns the next journey
  (`leavesOnDate: false`). Each leg lists the days the train runs. Start and destination must differ.
- The map frames itself: after a new starting station, a change to the hours slider or a journey,
  it flies to the area that matters (reachable stations, or the route) with the floating panels
  kept clear, capped at zoom 7. The slider waits for the handle to settle first, and browsers
  asking for reduced motion get an instant jump instead.
- `GET /api/direct?from=NDLS&to=MMCT&date=2026-11-28` lists trains that stop at both stations in order,
  with their running days; trains running on the date come first.
- `POST /api/chat` takes `{ messages: [{ role, content }] }` and answers with a `text/event-stream` of
  `activity`, `delta`, `action`, `error` and `done` events.
- `GET /health` is the deployment health check.
- Running days come from the feed's calendar (built into `data/network.json.gz`); special trains are
  also limited to their calendar dates. The coloured map remains a typical-day estimate that ignores
  running days.
- `public/map.html` draws the stations with Leaflet on Esri World Light Gray tiles; the slider filters by
  hours. With a destination it shows the fastest journey and, below it, every direct train (those
  running on the travel date first, the rest folded under "more on other days"). Each train links to
  IRCTC's search page (it can't be pre-filled from a link) with a "Copy details" button for the train
  number, station codes and date; EMU/MEMU/DEMU local trains (numbers starting 6 or 7) say to buy an
  unreserved ticket at the station or in the RailOne app instead.
- The travel-time surface is drawn by `public/isochrone.js`: a canvas layer that spreads each
  reachable station's time about 55 km (adding up to 80 minutes at the edge), takes the lowest time
  per grid cell and shades it on a continuous YlOrRd ramp over the 1–36 h bands, multiplied over the
  pale basemap. It redraws on zoom, pan and slider changes, and fades out at the slider's limit.
- The interface is bilingual. `public/i18n.js` exports `t()`, `applyTranslations()`,
  `wireLanguageSwitch()` and `onLangChange()`, with English and Hindi tables for the map page and the
  landing page. The language comes from `?lang=`, then `localStorage` (`railindia-lang`), then the
  browser; `/api/chat` receives it and the assistant replies in Hindi when the page is Hindi.
- The landing page (`public/index.html`) follows the layout language of aleria.ai: announcement
  strip, sticky header, a hero split into copy, screenshot and a numbered index, a four-step
  walkthrough (`#map`, `#hours`, `#planner`, `#assistant`) with a sticky rail driven by an
  IntersectionObserver, card grids for uses and audiences, and a dark footer. All its copy is in
  `public/i18n.js` under `home.*`; `tools/sync-en-keys.py` copies any new English string out of the
  markup into the `en` table so a missing key can never print as a raw key.

## Demand forecasting and booking chances (`/insights`)

Two models run on the server and are shown on their own page.

**Demand forecasting** (`lib/demand.js`, `GET /api/forecast?from=&to=&horizon=`). Five in-process
forecasters run over the same daily series for a route: seasonal naive as the baseline, Theta,
Holt-Winters with a damped trend, ridge regression on calendar features (weekday, season,
distance to a festival), and a patch-retrieval model that matches the last 28 days against
windows taken from other routes and reuses their continuations. That last one is a small
stand-in for a time-series foundation model such as TimesFM or Chronos: no pretrained weights,
just nearest-neighbour matching, so it also answers on a route with no history of its own. A
rolling-origin backtest of six folds scores every model with MAE, RMSE, MAPE, MASE and a
pinball loss, following the benchmark setup in the Grid Dynamics TSFM comparison; the winning
model supplies the 80% band drawn on the chart.

**Foundation models** (`lib/tsfm.js`). Two things on the page earn the name, and the page says
exactly what each one is. `GET /api/forecast/llm?from=&to=&horizon=` is the LLMTime recipe
(Gruver et al., 2023): the last 112 days are rescaled, written out as comma-separated integers
and the platform language model is asked to continue them, no training and no features. It is
scored with the same metrics and the same MASE denominator as the leaderboard, on the last two
folds (each fold is a separate call), and then asked for the forecast itself; the page merges the
row into the leaderboard when it arrives and tags it `2 folds`. Without `MANUS_API_URL` /
`MANUS_API_KEY` the endpoint answers 503 and the page leaves the row off.

`GET /api/booking/trajectory` reads the PNR Predict table as time series. For every waiting
list × class × WL band measured in all five windows (59 series, 6,192 passengers behind the
target cells), the could-travel rate at 2+ weeks, 1–2 weeks and 3–7 days is the context and the
1–3 days and under-1-day readings are the targets. Six forecasters compete leave-one-series-out,
weighted by the passengers in the target cells: persistence (the MASE unit), drift, pooled shift
(persistence plus the average far-to-near change of the other series), patch retrieval
(nearest neighbours over the other series' z-normalised contexts), the booking logistic model
refitted without the held-out series, and the language model continuing all 59 series in one
batched zero-shot prompt. Scores are MAE and RMSE in percentage points, MASE, the share of
target cells where the forecast lands inside the published 95% interval, and the share of
clear moves (≥3 pp) whose direction was called right. On this data the refitted logistic model
wins (MAE 8.3 pp, 88% inside the CI), pooled shift is second, the LLM and patch retrieval beat
persistence by about 10%, and drift is worse than doing nothing. `?llm=0` skips the model call.

Chronos, TimesFM and TTM checkpoints need a Python runtime, which this app deliberately does
not ship. `node tools/export-trajectories.js` writes `data/trajectories.csv` (one row per
series × step, with `role` = context/target and the passenger weight) so those models can be
run offline against the same split and compared with the numbers on the page.

**Booking confirmation** (`lib/booking.js`, `GET /api/booking?...`, `GET /api/booking/report`).
Fitted on measured outcomes, not guesses: PNR Predict's public dataset of 5,952 waitlisted
passengers on 2,824 waitlists across 1,379 trains, each PNR read before the chart was prepared
and again after it (CC BY 4.0, cached as `data/waitlist-confirmation-rates.csv`). Its 559 usable
cells — waiting list × class × time window × WL band, with passenger counts for confirmed, RAC
and still waitlisted — are fitted with two binomial logistic regressions by IRLS: one for
travelling at all (CNF or RAC), one for a berth of your own. The fit answers at any WL number
and lead time, where the published table has steps and hides thin cells, and it is scored by
four-fold cross-validation over the cells: ROC AUC 0.78, 18% less uncertainty than the overall
average rate, Brier 0.19, and a mean distance of 7.8 percentage points from the cells with
enough passengers to publish. `/api/booking` also returns the measured cell the ticket falls in,
so the smooth estimate always sits beside the raw evidence.

**Building your own dataset.** `tools/collect-availability.js` polls a watchlist of departures at
T-30, T-15, T-7, T-3, T-1 and on the day, appending each reading to JSONL, and
`tools/build-training-set.js` joins the pre-chart readings to the post-chart status into the same
cell schema, so either model can be refitted on data you own. Point `fetchAvailability` at an
IRCTC availability source and respect its terms. For yearly volumes, such as how many waitlisted
tickets are auto-cancelled, Ministry of Railways answers in Parliament and RTI replies are the
primary official sources.

The booking model runs on measured data. Seat demand is not published anywhere, so the forecasting
series is simulated from the real timetable and the festival calendar; the page says which is
which, and the forecasting algorithms, backtest and metrics would run unchanged on a real feed.
