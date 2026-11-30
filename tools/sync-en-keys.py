#!/usr/bin/env python3
"""Add any data-i18n key used by index.html that the English table is missing.

The English text in the markup is the source: it is copied into public/i18n.js so the
page never falls back to printing a raw key. Hindi is translated separately.
"""
import re
import sys
from bs4 import BeautifulSoup

HTML = 'public/index.html'
I18N = 'public/i18n.js'

soup = BeautifulSoup(open(HTML, encoding='utf-8').read(), 'html.parser')

wanted = {}  # key -> text
order = []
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
src = src.replace(marker, marker + "    // ---- Landing page, added from the markup ----\n" + lines, 1)
open(I18N, 'w', encoding='utf-8').write(src)
print('added to en:', len(missing))
for k in missing:
    print(' ', k, '=>', wanted[k][:70])
