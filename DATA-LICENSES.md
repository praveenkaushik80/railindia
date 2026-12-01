# Data and third-party terms

The MIT licence in `LICENSE` covers the source code of RailIndia. The data bundled with it, and
the services the app calls at runtime, are not ours to relicense. This file lists what each one
is and what you must respect if you reuse this repository.

## Timetable — `data/network.json.gz`

Built from the community Indian Railways GTFS feed by P. Radha Krishna
([Neo2308/indianrailways-gtfs](https://github.com/Neo2308/indianrailways-gtfs)), fetched from NTES
around November 2025 and packaged by
[reclaimchennai/India_GTFS](https://github.com/reclaimchennai/India_GTFS)
(`india/indian-railways.zip`). **No licence is stated by either project**, and this is not official
Indian Railways data. It is included here for a non-commercial demonstration; ask the author before
any commercial use, and rebuild it yourself with `npm run build-data` if you prefer not to rely on
the copy in this repository.

## Waitlist confirmation outcomes — `data/waitlist-confirmation-rates.csv`, `data/trajectories.csv`

PNR Predict, "Waitlist confirmation rates: WL number × class × days before chart"
(<https://pnrpredict.com/data/waitlist-confirmation-rates/>), 5,952 waitlisted passengers on 2,824
waitlists across 1,379 trains, updated 14 November 2026. Published under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/): you may share and adapt it, including
commercially, provided you credit the source. `data/trajectories.csv` is derived from the same
table by `tools/export-trajectories.js` and inherits that licence and its attribution requirement.
The attribution appears on the `/insights` page and in the README; keep it if you fork this.

## Map tiles and libraries

The map page loads [Leaflet](https://leafletjs.com/) (BSD-2-Clause) from a CDN and Esri World Light
Gray Canvas tiles, which are served under
[Esri's terms of use](https://www.esri.com/en-us/legal/terms/full-master-agreement) and are
attributed in the map's corner as the licence requires. No tiles are redistributed in this
repository.

## Services called at runtime

The AI assistant and the zero-shot forecaster call the hosting platform's language-model endpoint
(`MANUS_API_URL` / `MANUS_API_KEY`). Nothing is bundled; without those variables the assistant and
`/api/forecast/llm` simply report that the model is unavailable. If you point
`tools/collect-availability.js` at an IRCTC or third-party availability source, that source's terms
of use are yours to respect — the collector ships without one on purpose.

## A note on the forecasts

The demand series on `/insights` is simulated from the real timetable and the festival calendar,
because seat demand is not published anywhere. It is labelled as such on the page and carries no
third-party rights.
