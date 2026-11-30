#!/usr/bin/env python3
"""Add the English strings the insights page needs: the ones written in its markup
(copied out of the HTML) and the ones only the page script asks for (listed here)."""
import re
import subprocess
import sys
from bs4 import BeautifulSoup

HTML = 'public/insights.html'
I18N = 'public/i18n.js'

# Keys only used from JavaScript, so they are not in the markup.
SCRIPT_KEYS = {
    'ml.status.running': 'Running the models…',
    'ml.status.badRoute': 'Those two station codes do not make a route. Try NDLS, HWH, MAS or MMCT.',
    'ml.status.failed': 'The models did not answer. Try again in a moment.',
    'ml.status.done': '{from} → {to}, {trains} direct trains in the feed. Best model: {model}.',
    'ml.model.seasonal_naive': 'Seasonal naive',
    'ml.model.theta': 'Theta',
    'ml.model.ets_hw': 'Holt-Winters (ETS)',
    'ml.model.ridge_calendar': 'Ridge on calendar features',
    'ml.model.patch_retrieval': 'Patch retrieval',
    'ml.family.baseline': 'baseline',
    'ml.family.classical': 'classical',
    'ml.family.ml': 'machine learning',
    'ml.family.foundation': 'foundation-style',
    'ml.family.llm': 'LLM, zero-shot',
    'ml.model.llm_zero_shot': 'LLM zero-shot (LLMTime)',
    'ml.model.persistence': 'Persistence',
    'ml.model.drift': 'Drift',
    'ml.model.pooled_shift': 'Pooled shift',
    'ml.model.logistic_model': 'Logistic model',
    'ml.llm.running': 'Asking the language model to continue the series…',
    'ml.llm.unavailable': 'The language model is not reachable right now, so its row is left off the board.',
    'ml.llm.done': 'The language model ({model}) saw the last {days} days as plain integers and continued them with no training. It is scored on the last {folds} folds only, each a separate call, and cut the baseline error by {gain}% on them.',
    'ml.llm.foldsTag': '{n} folds',
    'ml.traj.series': 'series measured in all five windows',
    'ml.traj.passengers': 'passengers behind the forecast cells',
    'ml.traj.best': 'lowest error',
    'ml.traj.bestMae': 'mean error of the best model',
    'ml.traj.llmDone': 'The language model ({model}) continued all {n} series in one prompt, zero-shot.',
    'ml.traj.given': 'given',
    'ml.traj.forecast': 'forecast',
    'ml.traj.measured': 'Measured',
    'ml.chart.today': 'today',
    'ml.chart.breakeven': 'even odds at WL {n}',
    'ml.fig.recent': 'seats a day, last four weeks',
    'ml.fig.ahead': 'seats a day forecast',
    'ml.fig.change': 'change on the recent average',
    'ml.fig.peak': 'busiest day ahead, {n} seats',
    'ml.booking.pct': '{n}% could travel',
    'ml.band.likely': 'Very likely to travel',
    'ml.band.probable': 'Probably travels',
    'ml.band.borderline': 'Could go either way',
    'ml.band.unlikely': 'Unlikely to travel',
    'ml.booking.line': 'WL {wl} in {cls} on a {list} list, seen {window} before the chart. '
                       'The odds turn against you past WL {breakeven}.',
    'ml.booking.berth': 'A berth of your own: {n}%. The rest of those travelling are on RAC.',
    'ml.booking.noRac': 'This class has no RAC, so travelling means a seat of your own.',
    'ml.booking.why': 'What moved the answer, against an average waitlisted ticket',
    'ml.dial.caption': 'could travel',
    'ml.observed.pct': 'Measured: {n}%',
    'ml.observed.detail': 'of {n} passengers at WL {wl}, {window} before the chart, in the published table (95% interval {low}–{high}%).',
    'ml.observed.thin': 'The published table has too few passengers in this exact cell to show a measured rate, which is why the fitted curve is here.',
    'ml.window.Under 1 day': 'under a day',
    'ml.window.1–3 days': '1–3 days',
    'ml.window.3–7 days': '3–7 days',
    'ml.window.1–2 weeks': '1–2 weeks',
    'ml.window.2+ weeks': '2+ weeks',
    'ml.feature.waitlist': 'Your WL number',
    'ml.feature.leadTime': 'Time left before the chart',
    'ml.feature.waitlistXlead': 'WL number and time together',
    'ml.feature.class_SL': 'Sleeper class',
    'ml.feature.class_3A': 'AC 3-tier',
    'ml.feature.class_3E': 'AC 3 Economy',
    'ml.feature.class_2A': 'AC 2-tier',
    'ml.feature.class_1A': 'First AC',
    'ml.feature.class_CC': 'Chair car',
    'ml.feature.class_2S': 'Second sitting',
    'ml.feature.list_RLWL': 'Remote location list',
    'ml.feature.list_PQWL': 'Pooled quota list',
    'ml.feature.list_TQWL': 'Tatkal list',
    'ml.feature.list_RQWL': 'Roadside quota list',
    'ml.report.auc': 'cross-validated ROC AUC',
    'ml.report.skill': 'less uncertainty than the overall average',
    'ml.report.brier': 'Brier score',
    'ml.report.gap': 'average distance from a measured cell',
    'ml.report.passengers': 'waitlisted passengers followed to the chart',
}

soup = BeautifulSoup(open(HTML, encoding='utf-8').read(), 'html.parser')
wanted, order = dict(SCRIPT_KEYS), list(SCRIPT_KEYS)
for el in soup.find_all(True):
    for attr, kind in (('data-i18n', 'text'), ('data-i18n-html', 'html'),
                       ('data-i18n-placeholder', 'attr'), ('data-i18n-aria-label', 'attr'),
                       ('data-i18n-title', 'attr')):
        key = el.get(attr)
        if not key:
            continue
        if kind == 'html':
            value = el.decode_contents()
        elif kind == 'text':
            value = el.get_text()
        else:
            value = el.get(attr.replace('data-i18n-', '')) or ''
        value = re.sub(r'\s+', ' ', value).strip()
        if key not in wanted:
            wanted[key] = value
            order.append(key)

src = open(I18N, encoding='utf-8').read()
en_block = src.split("  en: {", 1)[1].split("\n  },", 1)[0]
existing = set(re.findall(r"'([^']+)':", en_block))
missing = [k for k in order if k not in existing]
if not missing:
    print('nothing to add')
    sys.exit(0)


def js(value):
    return value.replace('\\', '\\\\').replace("'", "\\'")


lines = ''.join(f"    '{k}': '{js(wanted[k])}',\n" for k in missing)
marker = "  en: {\n"
src = src.replace(marker, marker + "    // ---- Insights page: forecasting and booking chances ----\n" + lines, 1)
open(I18N, 'w', encoding='utf-8').write(src)
print('added to en:', len(missing))
for k in missing:
    print(' ', k, '=>', wanted[k][:60])
