"""The trajectory split, read from data/trajectories.csv.

Shared by tools/micro-llm-trajectories.py and tools/chronos-trajectories.py so both score
exactly the same 59 series: three readings of context (2+ weeks, 1–2 weeks, 3–7 days) and
two targets (1–3 days, under 1 day).
"""

import csv
import os
from collections import defaultdict

CSV = os.path.join(os.path.dirname(__file__), '..', 'data', 'trajectories.csv')
CONTEXT, TARGET = 3, 2


def load_series(path=CSV):
    rows = defaultdict(list)
    with open(path, newline='', encoding='utf-8') as fh:
        for row in csv.DictReader(fh):
            rows[row['series_id']].append(row)
    series = []
    for key, items in rows.items():
        items.sort(key=lambda r: int(r['step']))
        values = [float(r['could_travel_rate']) for r in items]
        if len(values) == CONTEXT + TARGET:
            series.append({'key': key, 'context': values[:CONTEXT], 'target': values[CONTEXT:]})
    return series
