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
optouts_js.append(js_var('REPLIES', optouts.REPLIES))
optouts_js.append(js_var('CLOSING', optouts.CLOSING))
optouts_js.append(js_var('TAIWAN', optouts.TAIWAN))
optouts_js.append(js_var('TAIWAN_REPLIES', optouts.TAIWAN_REPLIES))
optouts_js.append(js_var('SPECIFIC', optouts.SPECIFIC))
optouts_js.append(
    "export function filled(body, value) {\n"
    "  const start = body.indexOf('[');\n"
    "  if (start < 0) throw new Error('Expected one template field.');\n"
    "  const end = body.indexOf(']', start);\n"
    "  if (end < 0 || body.indexOf('[', start + 1) !== -1) throw new Error('Expected one template field.');\n"
    "  return body.slice(0, start) + value + body.slice(end + 1);\n"
    "}\n\n"
    "// Port of optouts.template(region, language=None, kind='marketing').\n"
    "export function template(region, language, kind) {\n"
    "  if (kind === undefined) kind = 'marketing';\n"
    "  const languages = REQUESTS[region];\n"
    "  if (!languages) throw new Error('Unknown region ' + region);\n"
    "  if (!language) language = Object.keys(languages)[0];\n"
    "  if (!(language in languages)) throw new Error('Languages for ' + region + ': ' + Object.keys(languages).join(', '));\n"
    "  const taiwaneseChinese = region === 'tw' && language === 'zh-Hant';\n"
    "  if (kind in REPLIES) return taiwaneseChinese ? TAIWAN_REPLIES[kind] : REPLIES[kind][language];\n"
    "  if (kind in SPECIFIC && region === 'cn') return SPECIFIC[kind][language];\n"
    "  if (kind === 'profile') {\n"
    "    let subject, body;\n"
    "    if (taiwaneseChinese) { subject = TAIWAN_PROFILE[0]; body = TAIWAN_PROFILE[1]; }\n"
    "    else { subject = PROFILE[language][0]; body = PROFILE[language][1]; }\n"
    "    if (region === 'cn' && language === 'en') {\n"
    "      body = 'Under Article 27, I expressly refuse further use of my publicly available information for business directories or sales leads. ' + body;\n"
    "    }\n"
    "    return [subject, languages[language][0] + '\\n\\n' + body];\n"
    "  }\n"
    "  if (kind !== 'marketing' && kind !== 'removal') {\n"
    "    throw new Error('Choose marketing, removal, profile, followup or verify. Only cn also offers listing and device.');\n"
    "  }\n"
    "  const pair = languages[language];\n"
    "  const taiwan = taiwaneseChinese ? TAIWAN : CLOSING[language];\n"
    "  if (kind === 'marketing') return [taiwan[0], pair[0] + '\\n\\n' + taiwan[2]];\n"
    "  return [taiwan[1], [pair[0], pair[1], taiwan[2]].join('\\n\\n')];\n"
    "}\n"
)
(DOCS_DATA / 'optouts.js').write_text(''.join(optouts_js), encoding='utf-8')

# --- broker types -----------------------------------------------------
bt = json.loads((SRC / 'fuck_data_brokers' / 'data' / 'broker_types.json').read_text(encoding='utf-8'))
(DOCS_DATA / 'broker_types.json').write_text(
    json.dumps(bt, ensure_ascii=False, indent=1), encoding='utf-8')

print('Wrote docs/data/laws.js, docs/data/optouts.js, docs/data/broker_types.json')
