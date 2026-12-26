// End-to-end DOM smoke test for the static web app, using jsdom.
// Drives docs/index.html + docs/js/app.js like a browser: setup, broker
// selection, letter generation, send channels, reply classification, Gmail
// send/scan (with stubbed fetch) and settings export.
//
// Usage (jsdom is not a repo dependency):
//   npm install --prefix /tmp/jsdom jsdom
//   NODE_PATH=/tmp/jsdom/node_modules node tools/smoke_dom.mjs
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { JSDOM } = require('jsdom');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DOCS = join(ROOT, 'docs');

const html = readFileSync(join(DOCS, 'index.html'), 'utf8');
const dom = new JSDOM(html, { url: 'https://example.github.io/f-ck_data_brokers/', pretendToBeVisual: true });
const { window } = dom;

// ---- browser globals ----
const alerts = [], prompts = [], promptDefaults = [], copied = [], fetchLog = [];
window.alert = (m) => alerts.push(String(m));
window.prompt = (msg, def) => {
  prompts.push(String(msg)); promptDefaults.push(String(def ?? ''));
  if (prompts.nextValue !== undefined) { const v = prompts.nextValue; prompts.nextValue = undefined; return v; }
  return null;
};
window.confirm = () => true;
window.open = () => ({ closed: true });
Object.defineProperty(window.navigator, 'clipboard', { value: { writeText: async (t) => { copied.push(String(t)); } }, configurable: true });
window.URL.createObjectURL = () => 'blob:smoke';
window.URL.revokeObjectURL = () => {};
window.HTMLAnchorElement.prototype.click = function () {};

for (const key of ['window', 'document', 'localStorage', 'navigator', 'location', 'history', 'HTMLElement', 'HTMLInputElement',
  'HTMLAnchorElement', 'Event', 'FormData', 'Blob', 'FileReader', 'Node', 'getComputedStyle', 'URL']) {
  globalThis[key] = window[key];
}
globalThis.alert = window.alert;
globalThis.prompt = window.prompt;
globalThis.confirm = window.confirm;
globalThis.__FDB_TODAY__ = '2026-06-15';

// ---- stubbed fetch: static broker data from disk, Gmail API from a fake ----
const gmailSent = [];
const fakeReplies = [
  { id: 'm1', from: 'privacy@data-axle.example', subject: 'Re: Privacy Rights Request [req-00000000]', date: 'Mon, 15 Jun 2026', body: 'We hold no matching records about you.' },
];
function jsonResponse(obj) { return { ok: true, status: 200, json: async () => obj }; }
globalThis.fetch = async (url, options = {}) => {
  const u = String(url);
  fetchLog.push({ url: u, method: options.method || 'GET' });
  if (u.startsWith('data/')) {
    return jsonResponse(JSON.parse(readFileSync(join(DOCS, u), 'utf8')));
  }
  if (u.includes('gmail.googleapis.com/gmail/v1/users/me/messages/send')) {
    gmailSent.push(JSON.parse(options.body));
    return jsonResponse({ id: 'sent-' + gmailSent.length });
  }
  if (u.includes('/messages?') && u.includes('maxResults')) {
    return jsonResponse({ messages: fakeReplies.map(r => ({ id: r.id })) });
  }
  if (u.includes('/messages/m1?format=metadata')) {
    const r = fakeReplies[0];
    return jsonResponse({ payload: { headers: [{ name: 'From', value: r.from }, { name: 'Subject', value: r.subject }, { name: 'Date', value: r.date }] } });
  }
  if (u.includes('/messages/m1?format=full')) {
    const r = fakeReplies[0];
    return jsonResponse({ payload: { mimeType: 'text/plain', body: { data: Buffer.from(r.body, 'utf8').toString('base64url') } } });
  }
  throw new Error('Unexpected fetch: ' + u);
};
const fetchedData = globalThis.fetch;

const tick = (ms = 10) => new Promise(r => setTimeout(r, ms));
const $ = (sel) => window.document.querySelector(sel);
const $$ = (sel) => [...window.document.querySelectorAll(sel)];
const click = (el) => { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })); };
const change = (el) => { el.dispatchEvent(new window.Event('change', { bubbles: true })); };
const visible = (id) => !window.document.getElementById(id).hidden;

// ---- boot the app ----
await import(pathToFileURL(join(DOCS, 'js', 'app.js')).href + '?smoke=' + Date.now());
await tick(30);
const state = () => JSON.parse(window.localStorage.getItem('fdb_web_state') || '{}');

assert.equal(visible('view-setup'), true, 'setup view shows first');
assert.equal(window.document.getElementById('tabs').hidden, true, 'tabs hidden before setup');
assert.ok(window.document.getElementById('setup-country').options.length > 50, 'country options populated');

// ---- 1. setup ----
const form = window.document.getElementById('setup-form');
form.elements.name.value = 'Ada Example';
form.elements.email.value = 'ada@example.com';
form.elements.email2.value = 'ada.old@example.com';
form.elements.city.value = 'San Francisco';
form.elements.region.value = 'California';
form.elements.country.value = 'california';
form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
await tick(80);
assert.equal(state().profile.name, 'Ada Example', 'profile saved to localStorage');
assert.equal(state().profile.place, 'california');
assert.equal(visible('view-brokers'), true, 'moved to brokers view after setup');
assert.equal(window.document.getElementById('tabs').hidden, false, 'tabs shown after setup');
assert.ok($$('#broker-list .broker-card').length > 100, 'broker list rendered');
assert.match($('#broker-count').textContent, /^\d+ brokers?$/);

// ---- 2. filtering ----
$('#broker-type').value = 'people-search'; change($('#broker-type'));
await tick(10);
assert.ok($$('#broker-list .broker-card').length > 5, 'people-search brokers shown');
assert.ok($$('#broker-list .broker-card .name').every(n => n.textContent.length > 0));
$('#broker-search').value = 'whitepages'; $('#broker-search').dispatchEvent(new window.Event('input', { bubbles: true }));
await tick(10);
assert.ok($$('#broker-list .broker-card').length >= 1, 'search narrows list');
$('#broker-search').value = ''; $('#broker-search').dispatchEvent(new window.Event('input', { bubbles: true }));
// pick the first two people-search brokers
const boxes = $$('#broker-list input[type=checkbox]');
boxes[0].checked = true; change(boxes[0]);
boxes[1].checked = true; change(boxes[1]);
await tick(10);
assert.equal(state().selection.length, 2, 'selection persisted in state');
const pickedIds = state().selection.slice();
assert.ok(pickedIds.every(id => id.startsWith('ca-') || id.startsWith('or-') || id.startsWith('tx-') || id.startsWith('more-')));

// also pick one form-only broker (no email)
$('#broker-method').value = 'form'; change($('#broker-method'));
$('#broker-type').value = ''; change($('#broker-type'));
await tick(10);
const formBox = $$('#broker-list .broker-card').find(card => /📝 form/.test(card.textContent) && !/📧 email/.test(card.textContent))?.querySelector('input');
assert.ok(formBox, 'a form-only broker exists in the registry');
formBox.checked = true; change(formBox);
await tick(10);
assert.equal(state().selection.length, 3, 'three brokers selected');

// ---- 3. generate letters ----
click(window.document.getElementById('broker-next'));
await tick(20);
assert.equal(visible('view-letters'), true, 'letters view visible');
assert.equal($$('#letter-list .letter').length, 3, 'three drafts rendered');
let st = state();
assert.equal(Object.keys(st.requests).length, 3, 'three requests stored');
const firstRef = Object.keys(st.requests)[0];
const firstReq = st.requests[firstRef];
assert.match(firstReq.subject, /California Consumer Privacy Act/);
assert.ok(firstReq.body.includes('Ada Example'));
assert.ok(firstReq.body.includes('San Francisco, California, california'), 'location uses values, not keys');
assert.ok(firstReq.body.includes('Reference ' + firstRef + '.'));
assert.ok(st.requests[firstRef].via === 'email' || st.requests[firstRef].via === 'form');
const formReq = Object.values(st.requests).find(r => r.via === 'form');
assert.ok(formReq, 'form-only broker got a form request');

// revisiting does not duplicate drafts
click(window.document.querySelector('#tab-brokers')); await tick(40);
click(window.document.getElementById('broker-next')); await tick(20);
assert.equal(Object.keys(state().requests).length, 3, 'no duplicate drafts on revisit');
assert.equal($$('#letter-list .letter').length, 3);

// edit a letter and confirm the edit survives another generate
prompts.nextValue = 'EDITED BODY';
click($$('#letter-list .letter [data-act="edit"]')[0]);
await tick(10);
st = state();
const editedRef = Object.keys(st.requests).find(ref => st.requests[ref].body === 'EDITED BODY');
assert.ok(editedRef, 'edited letter body saved');
click(window.document.querySelector('#tab-brokers')); await tick(40);
click(window.document.getElementById('broker-next')); await tick(20);
assert.equal(state().requests[editedRef].body, 'EDITED BODY', 'edit survives regenerating the list');
assert.equal(Object.keys(state().requests).length, 3, 'still three requests after edit + revisit');
// skip + restore
const skipBtn = $$('#letter-list .letter [data-act="skip"]')[0];
click(skipBtn); await tick(10);
assert.equal(Object.values(state().requests).filter(r => r.left_out).length, 1, 'one draft skipped');
click($$('#letter-list .letter [data-act="skip"]')[0]); await tick(10);
assert.equal(Object.values(state().requests).filter(r => r.left_out).length, 0, 'skip restored');
// copy body
copied.length = 0;
click($$('#letter-list .letter [data-act="copy"]')[1]);
await tick(10);
assert.ok(copied.some(c => c.includes('To the privacy contact at')), 'copy body copied letter text');

// ---- 4. send view ----
click(window.document.getElementById('letters-done'));
await tick(20);
assert.equal(visible('view-send'), true, 'send view visible');
const emailCount = Object.values(state().requests).filter(r => r.via === 'email' && r.state === 'draft').length;
assert.equal($$('#mailto-list .broker-card').length, emailCount, 'mailto queue has the email drafts');
assert.equal($$('#forms-list .broker-card').length, 1, 'web form checklist has the form-only broker');
assert.ok($('#forms-list .broker-card a.btn').href.startsWith('http'), 'form has a direct link');

// mark the first email as sent
const before = $$('#mailto-list .broker-card').length;
click($('#mailto-list .broker-card [data-act="sent"]')); await tick(10);
assert.equal($$('#mailto-list .broker-card').length, before - 1, 'marking sent removes it from queue');
assert.equal(Object.values(state().requests).filter(r => r.state === 'sent').length, 1);

// form status actions
click($('#forms-list .broker-card [data-act="noid"]')); await tick(10);
assert.equal(state().requests[formReq.ref].state, 'noid', 'form marked Requires ID -> refuse');
assert.ok(state().requests[formReq.ref].id_wall.includes('government identity document'));

// ---- 5. reply classifier + escalation ----
click(window.document.getElementById('tab-reply'));
await tick(10);
const sentRef = Object.values(state().requests).find(r => r.state === 'sent').ref;
$('#reply-text').value = 'We hold no matching records for you.';
$('#reply-ref').value = sentRef;
click(window.document.getElementById('reply-classify'));
await tick(10);
assert.equal($('#reply-heading').textContent, 'Classification: no_record');
assert.ok($('#reply-meaning').textContent.includes('nothing on you'));

$('#reply-text').value = 'Please send a copy of your government-issued ID to proceed.';
$('#reply-ref').value = sentRef;
click(window.document.getElementById('reply-classify'));
await tick(10);
assert.equal($('#reply-heading').textContent, 'Classification: wants_id');
const btnLabels = $$('#reply-actions button').map(b => b.textContent);
assert.ok(btnLabels.some(l => l.includes('counter-letter')), 'counter-letter offered');
assert.ok(btnLabels.some(l => l.includes('noid')), 'noid offered');
copied.length = 0;
click($$('#reply-actions button').find(b => b.textContent.includes('counter-letter')));
await tick(10);
assert.ok(copied.some(c => c.includes('You have asked for an identity document') && c.includes("California's regulations (11 CCR section 7026)")), 'counter-letter includes CCPA opt-out clause');
assert.ok(prompts.some(p => p.includes('Counter-letter')), 'counter-letter shown for copying');

$('#reply-text').value = 'Your request is declined.';
$('#reply-ref').value = sentRef;
click(window.document.getElementById('reply-classify')); await tick(10);
assert.equal($('#reply-heading').textContent, 'Classification: refused');
click($$('#reply-actions button').find(b => b.textContent.includes('7-day notice'))); await tick(10);
assert.ok(promptDefaults.some(p => p.includes('California Privacy Protection Agency')), 'final notice names regulator');
assert.ok(promptDefaults.some(p => p.includes('by 2026-06-22.')), 'final notice gives a 7-day deadline');

// ref detected from text
$('#reply-ref').value = '';
$('#reply-text').value = `Regarding ${sentRef}: your data has been deleted.`;
click(window.document.getElementById('reply-classify')); await tick(10);
assert.equal($('#reply-heading').textContent, 'Classification: done');

// ---- 6. Gmail OAuth + queue send + inbox scan ----
click(window.document.getElementById('tab-send')); await tick(20);
assert.equal(visible('ch-gmail'), true);
assert.equal($('#gmail-redirect-hint').textContent, 'https://example.github.io/f-ck_data_brokers/oauth2callback.html', 'redirect URI is relative to the Pages subpath');
$('#gmail-client-id').value = '123-abc.apps.googleusercontent.com';
click(window.document.getElementById('gmail-setup')); await tick(10);
assert.equal(visible('gmail-oauth'), true, 'sign-in button shown after saving client ID');
assert.equal(visible('gmail-send'), false, 'send panel hidden until authorized');
window.localStorage.setItem('fdb_gmail_token', 'fake-token');
click(window.document.getElementById('tab-send')); await tick(20);
assert.equal(visible('gmail-send'), true, 'send panel shown once authorized');
assert.equal(visible('gmail-inbox'), true, 'inbox panel shown once authorized');

// queue one more email draft then send via Gmail API
const pending = Object.values(state().requests).filter(r => r.via === 'email' && r.state === 'draft');
assert.ok(pending.length >= 1, 'at least one email draft pending');
$('#gmail-delay').value = '0';
click(window.document.getElementById('gmail-send-queue'));
await tick(80);
assert.equal(gmailSent.length, pending.length, 'Gmail API called for each queued email');
const rawDecoded = Buffer.from(gmailSent[0].raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
assert.ok(rawDecoded.startsWith('To: '), 'raw email has To header');
assert.ok(rawDecoded.includes('\r\nSubject: '), 'raw email has Subject header');
assert.ok(rawDecoded.includes('\r\n\r\n'), 'raw email has header/body separator');
assert.ok(rawDecoded.includes('California Consumer Privacy Act'), 'raw email carries the letter body');
assert.ok(Object.values(state().requests).filter(r => r.via === 'email' && r.state === 'sent').length === pending.length + 1, 'all queued emails marked sent');

// inbox scan
click(window.document.getElementById('gmail-scan')); await tick(80);
const scanRows = $$('#gmail-scan-result .broker-card');
assert.equal(scanRows.length, 1, 'scan lists one matching message');
click(scanRows[0].querySelector('button')); await tick(80);
assert.ok($('#reply-text').value.includes('no matching records'), 'scan opens message text');
assert.equal($('#reply-heading').textContent, 'Classification: no_record', 'scanned reply classified');

// ---- 7. settings ----
click(window.document.getElementById('tab-settings')); await tick(10);
assert.match($('#settings-info').textContent, /1 profile/);
click(window.document.getElementById('btn-export')); await tick(10);
assert.ok(window.localStorage.getItem('fdb_web_state').length > 100);
$('#set-avoid-apps').checked = true; change($('#set-avoid-apps'));
assert.equal(state().avoid_apps, true, 'setting saved');

// no unexpected alerts / errors
const realAlerts = alerts.filter(a => !/Client ID saved|Profile saved/.test(a));
assert.deepEqual(realAlerts, [], 'unexpected alerts: ' + JSON.stringify(realAlerts));
console.log('DOM smoke test PASSED:', {
  brokersLoaded: fetchLog.filter(f => f.url.startsWith('data/')).length + ' data files',
  requests: Object.keys(state().requests).length,
  gmailSent: gmailSent.length,
  copied: copied.length,
});
