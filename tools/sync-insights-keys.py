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
    'ml.chart.today': 'today',
    'ml.chart.breakeven': 'even odds at WL {n}',
    'ml.fig.recent': 'seats a day, last four weeks',
    'ml.fig.ahead': 'seats a day forecast',
    'ml.fig.change': 'change on the recent average',
    'ml.fig.peak': 'busiest day ahead, {n} seats',
    'ml.booking.pct': '{n}% chance of a seat',
    'ml.band.likely': 'Likely to confirm',
    'ml.band.probable': 'Probably confirms',
    'ml.band.borderline': 'Could go either way',
    'ml.band.unlikely': 'Unlikely to confirm',
    'ml.booking.line': 'WL {wl} in {cls}, {days} days out, {trains} direct trains on the day. '
                       'The model turns negative past WL {breakeven}.',
    'ml.booking.festival': 'This date sits in the {name} rush.',
    'ml.booking.why': 'What moved the answer',
    'ml.dial.caption': 'confirmation',
    'ml.feature.leadTime': 'How early you book',
    'ml.feature.waitlist': 'Waitlist position',
    'ml.feature.waitlistPerDay': 'Waitlist per day left',
    'ml.feature.demandRatio': 'How busy the date is',
    'ml.feature.festival': 'Festival rush',
    'ml.feature.weekend': 'Weekend departure',
    'ml.feature.routeSupply': 'Trains on the route',
    'ml.feature.clearance': 'How fast the class clears',
    'ml.feature.class_SL': 'Sleeper class',
    'ml.feature.class_3A': 'AC 3-tier',
    'ml.feature.class_2A': 'AC 2-tier',
    'ml.feature.class_1A': 'First AC',
    'ml.feature.class_CC': 'Chair car',
    'ml.feature.class_2S': 'Second sitting',
    'ml.feature.quota_TQ': 'Tatkal quota',
    'ml.feature.quota_LD': 'Ladies quota',
    'ml.feature.quota_SS': 'Senior citizen quota',
    'ml.feature.type_express': 'Express train',
    'ml.feature.type_passenger': 'Passenger train',
    'ml.report.auc': 'ROC AUC on held-out bookings',
    'ml.report.accuracy': 'accuracy',
    'ml.report.logloss': 'log loss',
    'ml.report.brier': 'Brier score',
    'ml.report.holdout': 'bookings held back from training',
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
