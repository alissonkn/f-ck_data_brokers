#!/usr/bin/env python3
"""Generate golden letter outputs from the Python CLI for the web app's tests.

The Python modules in src/fuck_data_brokers are the source of truth. This script
pins the clock to 2026-06-15, runs every public letter template, and writes
docs/test/golden_letters.json. The Node test compares the JS port's output with
these strings, so any drift between the web app and the CLI is caught.

Run from the repository root:  python3 tools/golden_letters.py
"""
import calendar
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'src'))

from fuck_data_brokers import clock, laws, templates  # noqa: E402

FIXED = calendar.timegm((2026, 6, 15, 12, 0, 0, 0, 0, 0))
clock.now = lambda: FIXED  # noqa: E731

TODAY = '2026-06-15'

PROFILES = {
    'us': {'name': 'Ada Example', 'email': 'ada@example.com', 'email2': 'ada.old@example.com',
           'city': 'San Francisco', 'region': 'California', 'country': 'california', 'place': 'california'},
    'usmin': {'name': 'Ada Example', 'email': 'ada@example.com', 'city': '', 'region': '', 'country': 'california', 'place': 'california'},
    'replyonly': {'name': 'Ada Example', 'email': 'req@example.com', 'email2': 'ada.old@example.com', 'reply_only': True,
                  'city': 'San Francisco', 'region': 'California', 'country': 'california', 'place': 'california'},
    'eu': {'name': 'Ada Example', 'email': 'ada@example.com', 'city': 'Berlin', 'region': '', 'country': 'Germany', 'place': 'eu'},
    'uk': {'name': 'Ada Example', 'email': 'ada@example.com', 'city': 'London', 'region': '', 'country': 'United Kingdom', 'place': 'uk'},
    'india': {'name': 'Ada Example', 'email': 'ada@example.com', 'city': 'Pune', 'region': '', 'country': 'India', 'place': 'india'},
    'taiwan': {'name': 'Ada Example', 'email': 'ada@example.com', 'city': 'Taipei', 'region': '', 'country': 'taiwan', 'place': 'taiwan'},
    'china': {'name': 'Ada Example', 'email': 'ada@example.com', 'city': 'Shanghai', 'region': '', 'country': 'china', 'place': 'china'},
    'hongkong': {'name': 'Ada Example', 'email': 'ada@example.com', 'regional_number': '+85221234567',
                 'city': 'Hong Kong', 'region': '', 'country': 'hong_kong', 'place': 'hong_kong'},
}

BROKERS = {
    'ccpa': {'name': 'Data Axle Inc.', 'category': 'marketing'},
    'subject': {'name': 'Aged Solar Leads', 'category': 'marketing', 'request_subject': 'Privacy Rights Request'},
    'app': {'name': 'Google', 'category': 'platform'},
    'tel': {'name': 'Acme Mobile', 'category': 'phone-company', 'only': ['california', 'us_other']},
    'plain': {'name': 'Brand Co', 'category': 'other'},
    'listing': {'name': 'Dir Co', 'category': 'listing'},
    'number': {'name': 'Num Co', 'category': 'number'},
}
# Python requests carry sent_at as a Unix timestamp; the web app stores the ISO day.
SENT_TS = calendar.timegm((2026, 6, 1, 12, 0, 0, 0, 0, 0))
REQUEST = {'ref': 'req-abcdef12', 'sent_at': SENT_TS, 'subject': 'Privacy Request [req-abcdef12]', 'state': 'sent'}
REQUEST_FOR_JS = {**REQUEST, 'sent_at': '2026-06-01'}

cases = {}


def add(name, value):
    subject, body = value
    cases[name] = {'subject': subject, 'body': body}


# --- first letters ---
add('first_us_ccpa', templates.first_letter(PROFILES['us'], BROKERS['ccpa'], 'ccpa', 'req-abcdef12', None))
add('first_us_subject', templates.first_letter(PROFILES['us'], BROKERS['subject'], 'ccpa', 'req-abcdef12', None))
add('first_us_min', templates.first_letter(PROFILES['usmin'], BROKERS['ccpa'], 'ccpa', 'req-abcdef12', None))
add('first_replyonly', templates.first_letter(PROFILES['replyonly'], BROKERS['ccpa'], 'ccpa', 'req-abcdef12', None))
add('first_app_keep', templates.first_letter(PROFILES['us'], BROKERS['app'], 'us_other', 'req-abcdef12', False))
add('first_app_all', templates.first_letter(PROFILES['us'], BROKERS['app'], 'us_other', 'req-abcdef12', True))
add('first_app_ask', templates.first_letter(PROFILES['us'], BROKERS['app'], 'us_other', 'req-abcdef12', None))
add('first_tel', templates.first_letter(PROFILES['us'], BROKERS['tel'], 'ccpa', 'req-abcdef12', 'tel'))
add('first_eu_gdpr', templates.first_letter(PROFILES['eu'], BROKERS['ccpa'], 'gdpr', 'req-abcdef12', None))
add('first_uk_gdpr', templates.first_letter(PROFILES['uk'], BROKERS['ccpa'], 'uk_gdpr', 'req-abcdef12', None))
add('first_india_policy', templates.first_letter(PROFILES['india'], BROKERS['ccpa'], 'dpdp', 'req-abcdef12', None))
add('first_taiwan_profile', templates.first_letter(PROFILES['taiwan'], BROKERS['plain'], 'tw_pdpa', 'req-abcdef12', None))
add('first_china_listing', templates.first_letter(PROFILES['china'], BROKERS['listing'], 'cn_pipl', 'req-abcdef12', None))
add('first_hk_number', templates.first_letter(PROFILES['hongkong'], BROKERS['number'], 'hk_pdpo', 'req-abcdef12', None))

# --- reminder ---
add('reminder_sent', templates.reminder_letter(PROFILES['us'], BROKERS['ccpa'], 'ccpa', REQUEST))
add('reminder_answered', templates.reminder_letter(PROFILES['us'], BROKERS['ccpa'], 'ccpa', {**REQUEST, 'state': 'answered'}))

# --- answers / counter-letters ---
for kind in ('form_broken', 'form_details', 'use_form', 'wants_id', 'wants_details', 'refused'):
    add('answer_ccpa_' + kind, templates.answer_letter(PROFILES['us'], BROKERS['ccpa'], 'ccpa', REQUEST, kind))
add('answer_gdpr_use_form', templates.answer_letter(PROFILES['eu'], BROKERS['ccpa'], 'gdpr', REQUEST, 'use_form'))
add('answer_replyonly_refused', templates.answer_letter(PROFILES['replyonly'], BROKERS['ccpa'], 'ccpa', REQUEST, 'refused'))

# --- partial and search-again follow-ups ---
add('partial_done_one', templates.partial_letter(PROFILES['us'], BROKERS['ccpa'], REQUEST, 'done', ['a@example.com']))
add('partial_no_record_three', templates.partial_letter(PROFILES['us'], BROKERS['ccpa'], REQUEST, 'no_record',
                                                        ['a@example.com', 'b@example.com', 'c@example.com']))
add('search_again_us', templates.search_again_letter(PROFILES['us'], BROKERS['ccpa'], REQUEST, ['ada@example.com']))
add('search_again_replyonly', templates.search_again_letter(PROFILES['replyonly'], BROKERS['ccpa'], REQUEST,
                                                             ['ada.old@example.com', 'ada@example.com']))

# --- final notice ---
add('final_ccpa', templates.final_notice(PROFILES['us'], BROKERS['ccpa'], 'ccpa', REQUEST))

# --- form text ---
cases['form_us'] = {'text': templates.form_text(PROFILES['us'], 'ccpa', 'req-abcdef12')}
cases['form_tel'] = {'text': templates.form_text(PROFILES['us'], 'ccpa', 'req-abcdef12', 'tel-acme')}

out = {
    'today': TODAY,
    'note': 'Generated by tools/golden_letters.py from the Python letter engine with the clock pinned to 2026-06-15.',
    'profiles': PROFILES,
    'brokers': BROKERS,
    'request': REQUEST_FOR_JS,
    'cases': cases,
}
target = ROOT / 'docs' / 'test' / 'golden_letters.json'
target.write_text(json.dumps(out, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
print('Wrote', target, 'with', len(cases), 'cases')
