<div align="center">

<a href="https://railindia-v4zcf6q9.manus.space" target="_blank">
<img width="1471" alt="RailIndia: a travel-time map of the Indian railway network" src="https://raw.githubusercontent.com/praveenkaushik80/railindia/main/public/shots/map.png" />
</a>

<br/>
<br/>

# RailIndia: A Travel-Time Map of Indian Railways

<p align="center"><b>Isochrone Map&nbsp; ◦ &nbsp;Real Journey Planner&nbsp; ◦ &nbsp;Measured Booking Odds&nbsp; ◦ &nbsp;English &amp; हिन्दी</b></p>

<h4 align="center">
  <a href="https://railindia-v4zcf6q9.manus.space">🌐 Live site</a>&nbsp; • &nbsp;
  <a href="https://railindia-v4zcf6q9.manus.space/map">🗺️ Map</a>&nbsp; • &nbsp;
  <a href="https://railindia-v4zcf6q9.manus.space/insights">📊 Insights</a>&nbsp; • &nbsp;
  <a href="https://railindia-v4zcf6q9.manus.space/compare">⚖️ Model comparison</a>&nbsp; • &nbsp;
  <a href="#quickstart">⚡ Quickstart</a>&nbsp; • &nbsp;
  <a href="#benchmarks">🧪 Benchmarks</a>&nbsp;
</h4>

</div>

<details open>
<summary><h2>Updates</h2></summary>

- [Dec '26] **RailIndia as an MCP server**: `POST /mcp` offers the assistant's four timetable tools and the booking-chance model to Claude, ChatGPT, Cursor and any other MCP client, read-only and with no key.
- [Dec '26] **Model comparison page**: `/compare` puts every scored forecaster on one table with MAE, MASE, CI coverage and CPU time per series.
- [Dec '26] **A suggestion box that bots cannot farm**: a signed single-use arithmetic challenge, a honeypot field and a per-visitor rate limit sit in front of durable storage, with a visible confirmation panel when a suggestion lands.
- [Dec '26] **Weekly feedback digest**: `tools/summarize-feedback.js` groups the week's suggestions into themes with a language model, repairs the model's bookkeeping, and never loses a suggestion.
- [Nov '26] **Time-series foundation models**: LLMTime zero-shot forecasting and a 59-series chart-approach trajectory benchmark on the PNR Predict data, scored leave-one-series-out.
- [Nov '26] **Booking confirmation model**: two binomial logistic regressions fitted on 5,952 measured waitlisted passengers, cross-validated, shown next to the raw published cell.
- [Nov '26] **Bilingual interface**: every page in English and Hindi, with parity between the two tables enforced by the test suite.

</details>

# What is RailIndia?

Timetables answer "when does this train leave?". They do not answer the question people actually
start a trip with: **where can I get to from here, and how long will it take?** The Indian network
has 8,541 stations and 9,795 trains, and no amount of scrolling through a departure board turns
that into a sense of distance in hours.

RailIndia turns the timetable into a **map of time**. Pick a station and the country is shaded by
how long it takes to reach each place by train. Add a destination and a travel date and you get
the fastest real journey — with the trains that run on those days — plus every direct train. Ask
the built-in assistant in plain English or Hindi and it moves the map for you.

### TL;DR

<blockquote>RailIndia is a <b>zero-dependency</b> travel-time map of Indian Railways that answers <b>where you can get to</b>, not just when a train leaves, with a <b>real journey planner</b>, a <b>bilingual AI assistant</b>, and <b>booking odds fitted on measured outcomes</b>.</blockquote>

### Compare with a timetable app

| | Timetable app | **RailIndia** |
|---|---|---|
| **Question answered** | "when does 12951 leave?" | "where can I be in 9 hours?" |
| **View** | a list of departures | the country shaded by travel time |
| **Planning** | one train at a time | fastest journey with changes, on a real date |
| **Booking odds** | "WL 12" and good luck | a fitted probability beside the measured cell |
| **Language** | English | English and हिन्दी throughout |

It is useful for planning a weekend away, choosing between two job offers by commute, finding
the far end of an overnight train, teaching the shape of the network, or simply learning how
big India is in hours rather than kilometres.

# Quickstart

```bash
git clone https://github.com/praveenkaushik80/railindia.git
cd railindia
npm start
```

No install step and no runtime dependencies: Node 22 and the repository are the whole stack.
Open <http://localhost:3000> for the landing page; the map itself is at `/map`.

```text
/map#HWH                      start from Howrah
/map#NDLS/MMCT                add a destination
/map#NDLS/MMCT/2026-12-05     …on a travel date
/map?chat=1                   open the assistant
/map?ask=overnight+from+Pune  ask straight away
```

### What you need

- **Nothing, for the map and the planner.** The timetable ships in the repository
  (`data/network.json.gz`) and every search runs in memory.
- **`MANUS_API_URL` and `MANUS_API_KEY`, for the AI parts.** The assistant and the zero-shot
  forecaster call the platform's built-in models. Without them those endpoints answer 503 and
  the rest of the app is unaffected; visitors never need a key of their own.

### [See it running →](https://railindia-v4zcf6q9.manus.space)

The live deployment is the same container this repository builds.

# Usage Guide

## Step 1: Read the map

`GET /api/times?from=NDLS` runs a shortest-path search over the timetable: each leg is the
fastest scheduled ride between two stops of one train, and every change costs 30 minutes.
`public/isochrone.js` paints the result as a canvas layer — each reachable station spreads its
time about 55 km (adding up to 80 minutes at the edge), the lowest time per grid cell wins, and
the 1–36 h bands are shaded on a continuous YlOrRd ramp multiplied over the pale basemap.

<details>
<summary>Framing, the hours slider and reduced motion:</summary>
<br>

After a new starting station, a change to the slider or a new journey, the map flies to the area
that matters with the floating panels kept clear, capped at zoom 7. The slider waits for the
handle to settle before moving anything, and browsers asking for reduced motion get an instant
jump instead of a flight.

</details>

## Step 2: Plan a real journey

```bash
curl 'http://localhost:3000/api/journey?from=NDLS&to=MMCT&date=2026-12-05'
curl 'http://localhost:3000/api/direct?from=NDLS&to=MMCT&date=2026-12-05'
```

The planner uses only trains running on the days involved, waits for each train's next
departure, needs 30 minutes to change, tries a start at every hour and keeps the shortest
journey of up to four days. If nothing leaves on the chosen day it returns the next one with
`leavesOnDate: false`.

<details>
<summary>Booking a train it found:</summary>
<br>

Each train links to IRCTC's search page, which cannot be pre-filled from a link, so there is a
"Copy details" button for the train number, station codes and date. EMU/MEMU/DEMU locals
(numbers starting 6 or 7) say to buy an unreserved ticket at the station or in RailOne instead.

</details>

<details>
<summary>What the model does not know:</summary>
<br>

Real waiting time for connections is not modelled on the coloured map, so multi-change journeys
there are optimistic; the journey planner does model it. Running days come from the feed's
calendar, and the coloured map stays a typical-day estimate. The feed itself misses some trains
(for example Vande Bharat 22439 New Delhi–Katra).

</details>

## Step 3: Ask instead of click

```bash
curl -N -X POST http://localhost:3000/api/chat \
  -H 'Content-Type: application/json' \
  -d '{"messages":[{"role":"user","content":"Overnight trains from Pune to Goa on Friday"}]}'
```

The loop lives on the server (`lib/chat.js`): the model calls `find_stations`, `direct_trains`,
`fastest_journey` and `reachable_within` against the same in-memory timetable, and the answer
streams back as `activity`, `delta`, `action`, `error` and `done` events. `fastest_journey` and
`reachable_within` also move the map. The browser keeps the plain question-and-answer history;
the server stores nothing.

<details>
<summary>Choosing models:</summary>
<br>

`RAILINDIA_CHAT_MODEL` sets the assistant's model (default `claude-sonnet-4-6`, which the
platform catalog now lists as retired and aliases to a current model — set the variable to move
to a listed id). `RAILINDIA_TSFM_MODEL` sets the zero-shot forecaster (default
`gemini-3.5-flash-lite`: a digits-only continuation wants the cheapest fast model).
`RAILINDIA_SUMMARY_MODEL` sets the feedback digest (default `gpt-6-luna`).

</details>

<details>
<summary>Both languages:</summary>
<br>

`public/i18n.js` exports `t()`, `applyTranslations()`, `wireLanguageSwitch()` and
`onLangChange()` with English and Hindi tables for every page. The language comes from `?lang=`,
then `localStorage` (`railindia-lang`), then the browser, and `/api/chat` receives it so the
assistant answers in Hindi on a Hindi page. `tools/sync-en-keys.py` copies new English strings
out of the markup into the `en` table, and the tests fail on any key, placeholder or tag that
exists in one language but not the other.

</details>

### Use it from Claude and other AI apps (MCP)

The same tools are offered to outside assistants over the
[Model Context Protocol](https://modelcontextprotocol.io/) at **`/mcp`**, so an AI app can plan
Indian rail journeys with RailIndia's timetable instead of guessing:

| Tool | What it answers |
|---|---|
| `find_stations` | station codes for a place name |
| `direct_trains` | trains between two stations, with running days |
| `fastest_journey` | the shortest real journey on a date, with changes, plus a map link |
| `reachable_within` | how many stations are reachable in N hours, and the farthest |
| `booking_chance` | the chance a waitlisted ticket can travel, and of a full berth |

```bash
# Claude Code
claude mcp add --transport http railindia https://railindia-v4zcf6q9.manus.space/mcp
```

In Claude (web or desktop): **Settings → Connectors → Add custom connector**, name it RailIndia
and paste `https://railindia-v4zcf6q9.manus.space/mcp`; no authentication is needed. Any client
that only speaks stdio can reach it through `npx -y mcp-remote <url>`.

<details>
<summary>How the endpoint works:</summary>
<br>

`lib/mcp.js` implements the Streamable HTTP transport statelessly: each `POST /mcp` carries one
JSON-RPC message or a batch and gets plain JSON back, notifications get `202`, and `GET`/`DELETE`
answer `405` because the server never pushes anything. It negotiates protocol versions
2025-06-18, 2025-03-26 and 2024-11-05. The timetable tools are the assistant's own definitions
and runners, imported from `lib/chat.js`, so the two can never disagree. Every tool is marked
read-only, a bad argument comes back as a tool error the model can correct, requests are limited
to 120 a minute per client (`RAILINDIA_MCP_RPM`), and a browser `Origin` from another site is
refused so a web page cannot drive the endpoint through a visitor. Nothing touches the
suggestion box or storage.

```bash
curl -s -X POST http://localhost:3000/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"booking_chance","arguments":{"waitlist":18,"class":"3A","days_before_departure":7}}}'
```

</details>

## Step 4: Run the models (`/insights`, `/compare`)

```bash
curl 'http://localhost:3000/api/forecast?from=NDLS&to=MMCT&horizon=14'
curl 'http://localhost:3000/api/booking?wl=12&class=SL&quota=GNWL&days=7'
curl 'http://localhost:3000/api/booking/trajectory'
curl 'http://localhost:3000/api/compare'
```

<details>
<summary>Demand forecasting (<code>lib/demand.js</code>):</summary>
<br>

Five forecasters run over the same daily series for a route: seasonal naive as the baseline,
Theta, damped Holt-Winters, ridge regression on calendar features (weekday, season, distance to
a festival), and patch retrieval that matches the last 28 days against windows from other routes
and reuses their continuations — a small stand-in for TimesFM or Chronos that also answers on a
route with no history of its own. A six-fold rolling-origin backtest scores every model with
MAE, RMSE, MAPE, MASE and pinball loss, following the Grid Dynamics TSFM comparison; the winner
supplies the 80% band on the chart.

</details>

<details>
<summary>Foundation models (<code>lib/tsfm.js</code>):</summary>
<br>

`GET /api/forecast/llm` is the LLMTime recipe (Gruver et al., 2023): the last 112 days are
rescaled, written as comma-separated integers, and the language model continues them — no
training, no features. It is scored with the same metrics and the same MASE denominator as the
leaderboard on the last two folds, each fold a separate call, and the page merges the row in
when it arrives, tagged `2 folds`. Without platform credentials the endpoint answers 503 and the
row is simply absent.

</details>

<details>
<summary>Booking confirmation (<code>lib/booking.js</code>):</summary>
<br>

Fitted on measured outcomes, not guesses: PNR Predict's public dataset of 5,952 waitlisted
passengers on 2,824 waitlists across 1,379 trains, each PNR read before the chart was prepared
and again after it. Its 559 usable cells — waiting list × class × window × WL band — are fitted
with two binomial logistic regressions by IRLS: one for travelling at all (CNF or RAC), one for
a berth of your own. The fit answers at any WL number and lead time, where the published table
has steps and hides thin cells, and `/api/booking` returns the measured cell beside the estimate
so the smooth number never stands alone.

</details>

<details>
<summary>Building your own dataset:</summary>
<br>

`tools/collect-availability.js` polls a watchlist of departures at T-30, T-15, T-7, T-3, T-1 and
on the day, appending each reading to JSONL; `tools/build-training-set.js` joins the pre-chart
readings to the post-chart status in the same cell schema, so either model can be refitted on
data you own. Point `fetchAvailability` at an IRCTC availability source and respect its terms.
For yearly volumes — how many waitlisted tickets are auto-cancelled, say — Ministry of Railways
answers in Parliament and RTI replies are the primary official sources.

</details>

## Step 5: Collect suggestions

The footer carries a small box: an optional address and a suggestion. `POST /api/feedback`
validates it (4–2,000 characters, a plausible address), stores one JSON object per suggestion in
durable storage under `private/feedback/v1/`, which the platform never serves to the web, and
replaces the form with a confirmation panel.

```bash
node tools/read-feedback.js                 # newest first
node tools/delete-feedback.js 3 4 --yes     # withdraw entries
node tools/summarize-feedback.js --days 7   # themed digest
bash tools/smoke-feedback.sh                # exercise the whole flow
```

<details>
<summary>Keeping bots out:</summary>
<br>

Three cheap checks sit in front of the store: a honeypot field no person can see, five posts per
visitor per ten minutes (HTTP 429 `tooMany`), and a sum to solve.
`GET /api/feedback/challenge` returns `{question:"7 + 5", token, expires}`, where the token is an
HMAC-signed payload holding only a nonce, the expiry and a hash of the answer — the answer
cannot be read out of it and the server remembers nothing between the two requests. A missing,
forged, expired, replayed or wrong answer is refused with 400 `{"error":"captcha"}` before
validation, and a token posts exactly one suggestion.

</details>

<details>
<summary>Reading, withdrawing and the weekly digest:</summary>
<br>

`GET /api/feedback` returns the list as JSON, but exists **only** when `RAILINDIA_ADMIN_TOKEN` is
set (otherwise 404) and wants that token as `?token=` or `X-Admin-Token`. Withdrawing an entry
writes a marker under `private/feedback/v1/removals/`, because the runtime storage API cannot
delete an object and an overwritten one keeps serving its old bytes from the CDN; every reader
skips those numbers and the numbering carries on. `tools/summarize-feedback.js` groups the
week's suggestions into themes with the language model, drops unknown or duplicated numbers from
its answer, keyword-groups anything it forgot, and falls back to keywords entirely when the
model is unreachable — so no suggestion can fall out of the digest.

</details>

# Benchmarks

### Booking trajectories, leave-one-series-out

`GET /api/booking/trajectory` reads the PNR Predict table as time series. For every waiting list
× class × WL band measured in all five windows (59 series, 6,192 passengers behind the target
cells), the could-travel rate at 2+ weeks, 1–2 weeks and 3–7 days is the context, and the 1–3
days and under-1-day readings are the targets. Six forecasters compete leave-one-series-out,
weighted by passengers.

| Forecaster | MAE (pp) | RMSE (pp) | MASE | Inside 95% CI | Direction |
|---|---|---|---|---|---|
| **Booking logistic, refitted** | **8.3** | **11.5** | **0.66** | **88%** | 92% |
| Pooled shift | 9.6 | 12.5 | 0.77 | 74% | 91% |
| LLM zero-shot (59 series, one prompt) | 10.7 | 14.8 | 0.86 | 65% | 70% |
| Patch retrieval | 11.5 | 16.2 | 0.92 | 65% | 91% |
| Persistence (baseline) | 12.5 | 17.1 | 1.00 | 62% | — |
| Drift | 13.0 | 18.1 | 1.04 | 61% | 69% |

The refitted logistic model wins on every column, pooled shift is second, the language model and
patch retrieval beat persistence by 14% and 8%, and drift is worse than doing nothing.

### Models that run on your CPU

Pretrained checkpoints need a Python runtime, which the app deliberately does not ship, so they
compete offline: a script forecasts the exported series, `tools/score-external-trajectories.js`
stores the result in `data/offline-forecasts.json`, and `lib/tsfm.js` scores it on the live page
with the same code, series and weights as every other row.

```bash
pip install torch --index-url https://download.pytorch.org/whl/cpu
pip install transformers chronos-forecasting

python3 tools/chronos-trajectories.py --model amazon/chronos-bolt-tiny --out results/chronos.json
node tools/score-external-trajectories.js results/chronos.json --save chronos_bolt_tiny
```

**A real time-series foundation model earns its place.** Chronos-Bolt tiny is 9M parameters,
answers all 59 series in about a second on a plain CPU (~1 ms each), needs no prompt, and lands
at **MAE 10.5 pp, MASE 0.84, 67% inside the CI** — ahead of patch retrieval and of the cloud
language model, behind only the two models fitted on this dataset. It ships as the
`chronos_bolt_tiny` row, tagged as an offline run with the date it was produced.

**Small general-purpose language models do not.** The checkpoints in the
[MicroLLM lab](https://github.com/robss2020/microllm-lab) are 26M–360M text models, not
forecasters; asked for the same continuations through the LLMTime recipe
(`tools/micro-llm-trajectories.py`), every one of them was worse than carrying the last value
forward:

| Model | Params | MAE (pp) | MASE | Unreadable answers | CPU time |
|---|---:|---:|---:|---:|---:|
| Chronos-Bolt tiny *(a real TSFM, for scale)* | 9M | 10.5 | **0.84** | 0 | 0.001 s/series |
| Persistence *(baseline)* | — | 12.5 | 1.00 | — | — |
| GPT-2 124M | 124M | 14.4 | 1.15 | 49/59 | 0.36 s/series |
| SmolLM2 135M Instruct | 135M | 17.9 | 1.43 | 3/59 | 0.84 s/series |
| MiniMind2 Small | 26M | 18.0 | 1.44 | 39/59 | 0.19 s/series |
| SmolLM2 360M Instruct | 360M | 22.1 | 1.77 | 8/59 | 0.85 s/series |

The failure is not subtle: GPT-2 and MiniMind2 mostly emit text with no usable number in it (the
scorer then falls back to persistence for that series, which flatters them), and the SmolLM2
models answer confidently with numbers that ignore the trend. Bigger did not help — 360M was the
worst of the four. A 135M text model cannot do the arithmetic this task needs, which is exactly
what the MicroLLM lab says about its own checkpoints; a 9M model pretrained on time series can.

Scores are MAE and RMSE in percentage points, MASE, the share of target cells landing inside the
published 95% interval, and the share of clear moves (≥3 pp) whose direction was called right.
`?llm=0` skips the model call.

### Booking confirmation, four-fold cross-validation

Over the 559 measured cells: **ROC AUC 0.78**, **18% less uncertainty** than the overall average
rate, **Brier 0.19**, and a mean distance of **7.8 percentage points** from the cells with enough
passengers to publish.

### Reproducing it elsewhere

Chronos, TimesFM and TTM checkpoints need a Python runtime, which this app deliberately does not
ship. `node tools/export-trajectories.js` writes `data/trajectories.csv` — one row per series ×
step, with `role` = context/target and the passenger weight — so those models can be run offline
against the same split and compared with the numbers above.

### Tests

```bash
npm test              # node --test, no dependencies; ~10 s
npm run test:offline  # the same without the language-model calls
```

58 checks: timetable helpers, the forecasters (shape, determinism, metric arithmetic, leaderboard
ordering), the booking model (monotone in the WL number, berth never above travel, no-RAC
classes, observed-cell lookup, validation, cross-validated quality floors), the LLMTime encoding
and trajectory benchmark, every HTTP endpoint including its 400/404/405/429/503 paths and path
traversal, English/Hindi parity, suggestion validation with the rate limit and the signed
challenge, and the data tools on fixtures.

# Project structure

| Path | Responsibility |
|---|---|
| `server.js` | HTTP routing, JSON API, chat endpoint, static files with ETags |
| `lib/network.js` | The timetable in memory and every search over it |
| `lib/chat.js` | The assistant: prompt, tools, model loop, event stream |
| `lib/demand.js`, `lib/booking.js`, `lib/tsfm.js` | Forecasters and backtest; booking model; foundation-model forecasting |
| `lib/feedback.js`, `lib/captcha.js` | The suggestion box: validation, rate limit, storage, spam check |
| `public/index.html`, `map.html`, `insights.html` | Landing page, map, models page |
| `public/isochrone.js`, `chat.js`, `i18n.js` | Travel-time canvas layer, chat UI, translations |
| `data/network.json.gz` | The built timetable network (8,541 stations, 9,795 trains) |
| `data/waitlist-confirmation-rates.csv`, `data/trajectories.csv` | PNR Predict dataset and its exported series |
| `scripts/build-network.js` | Rebuilds the network from the GTFS feed (`npm run build-data`) |
| `tools/` | Feedback tools, availability collector, training-set builder, i18n key sync |
| `test/` | The test suite |

# Data

- **Timetable**: the community Indian Railways GTFS feed by P. Radha Krishna
  ([Neo2308/indianrailways-gtfs](https://github.com/Neo2308/indianrailways-gtfs)), fetched from
  NTES around Nov 2025, as packaged by
  [reclaimchennai/India_GTFS](https://github.com/reclaimchennai/India_GTFS). It is not official
  Indian Railways data and **no licence is stated**, so check with the author before commercial
  use. `npm run build-data` rebuilds `data/network.json.gz` from the latest feed; special trains
  whose calendar has ended are dropped, regular trains are always kept.
- **Waitlist outcomes**: [PNR Predict](https://pnrpredict.com/data/waitlist-confirmation-rates/),
  CC BY 4.0, measured rather than estimated.
- **Simulated**: seat demand is not published anywhere, so the forecasting series is simulated
  from the real timetable and the festival calendar. The page says which is which, and the
  algorithms, backtest and metrics would run unchanged on a real feed.

---

# ⭐ Support Us

Leave a star 🌟 if this is useful, and send a suggestion through the box in the site's footer —
it reaches a weekly digest that is actually read.

The code is MIT licensed — see [LICENSE](LICENSE). The bundled data is not ours to relicense:
what applies to each file, to the map tiles and to the runtime model endpoint is set out in
[DATA-LICENSES.md](DATA-LICENSES.md).

---

Built with [Manus](https://manus.im) · [railindia-v4zcf6q9.manus.space](https://railindia-v4zcf6q9.manus.space)
