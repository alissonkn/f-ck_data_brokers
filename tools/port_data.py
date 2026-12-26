#!/usr/bin/env python3
"""Port the Python law / opt-out / type data into self-contained JS modules for the static web app.

Run from the repository root. Reads src/fuck_data_brokers/{laws,optouts}.py and
data/broker_types.json and writes docs/data/*.js with identical values so the
browser generates byte-for-byte the same letters as the CLI tool.
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'src'
DOCS_DATA = ROOT / 'docs' / 'data'
DOCS_DATA.mkdir(parents=True, exist_ok=True)

sys.path.insert(0, str(SRC))

from fuck_data_brokers import laws, optouts  # noqa: E402


def js_var(name, value, indent=2):
    return 'export const ' + name + ' = ' + json.dumps(value, ensure_ascii=False, indent=indent) + ';\n'


# --- laws -------------------------------------------------------------
laws_js = []
laws_js.append('// Ported from src/fuck_data_brokers/laws.py — do not edit by hand.\n')
laws_js.append(js_var('PLACES', laws.PLACES))
laws_js.append(js_var('LAW_NAME', laws.LAW_NAME))
laws_js.append(js_var('LAW_TEXT', laws.LAW_TEXT))
laws_js.append(js_var('DEADLINE_DAYS', laws.DEADLINE_DAYS))
laws_js.append(js_var('REGULATOR', laws.REGULATOR))
laws_js.append(js_var('NOTICE_DAYS', laws.NOTICE_DAYS))
laws_js.append("export const US_PLACES = " + json.dumps(laws.US_PLACES) + ";\n")
laws_js.append(
    "export function lawOf(place) {\n"
    "  return PLACES[place] && PLACES[place][1] || 'policy';\n"
    "}\n"
)

(DOCS_DATA / 'laws.js').write_text(''.join(laws_js), encoding='utf-8')

# --- optouts ----------------------------------------------------------
optouts_js = []
optouts_js.append('// Ported from src/fuck_data_brokers/optouts.py — do not edit by hand.\n')
optouts_js.append(js_var('REQUESTS', optouts.REQUESTS))
optouts_js.append(js_var('PROFILE', optouts.PROFILE))
optouts_js.append(js_var('TAIWAN_PROFILE', optouts.TAIWAN_PROFILE))
optouts_js.append(js_var('SPECIFIC', optouts.SPECIFIC))
optouts_js.append(
    "export function filled(template, lookup) {\n"
    "  return String(template).replace(/\\[[^\\]]*\\]/g, lookup);\n"
    "}\n"
)
optouts_js.append(
    "export function template(code, kind) {\n"
    "  const group = REQUESTS[code];\n"
    "  if (!group) return null;\n"
    "  const language = Object.keys(group)[0];\n"
    "  const pair = group[language];\n"
    "  const subject = pair[0];\n"
    "  const body = kind === 'removal' && pair.length > 1 ? pair[1] : pair[0];\n"
    "  return [subject, body];\n"
    "}\n"
)
(DOCS_DATA / 'optouts.js').write_text(''.join(optouts_js), encoding='utf-8')

# --- broker types -----------------------------------------------------
bt = json.loads((SRC / 'fuck_data_brokers' / 'data' / 'broker_types.json').read_text(encoding='utf-8'))
(DOCS_DATA / 'broker_types.json').write_text(
    json.dumps(bt, ensure_ascii=False, indent=1), encoding='utf-8')

print('Wrote docs/data/laws.js, docs/data/optouts.js, docs/data/broker_types.json')
