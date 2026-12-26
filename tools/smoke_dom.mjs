// End-to-end DOM smoke test for the static web app, using jsdom.
// Drives docs/index.html + docs/js/app.js like a browser: setup, strict location
// filter, bulk "select all shown" / "generate for all shown", on-demand letter
// bodies, send channels, reply classification, new-tab OAuth (Google +
// Microsoft, with stubbed APIs) and settings export.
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

// ---- browser globals & stubs ----
const alerts = [], prompts = [], promptDefaults = [], copied = [], opened = [], fetchLog = [];
window.alert = (m) => alerts.push(String(m));
window.prompt = (msg, def) => {
  prompts.push(String(msg)); promptDefaults.push(String(def ?? ''));
  if (prompts.nextValue !== undefined) { const v = prompts.nextValue; prompts.nextValue = undefined; return v; }
  return null;
};
window.confirm = () => true;
window.open = (url, target) => { opened.push({ url: String(url), target: target || '' }); return { closed: false }; };
Object.defineProperty(window.navigator, 'clipboard', { value: { writeText: async (t) => { copied.push(String(t)); } }, configurable: true });
window.URL.createObjectURL = () => 'blob:smoke';
window.URL.revokeObjectURL = () => {};
window.HTMLAnchorElement.prototype.click = function () {};
for (const key of ['window', 'document', 'localStorage', 'navigator', 'location', 'history', 'HTMLElement', 'HTMLInputElement',
  'HTMLAnchorElement', 'Event', 'StorageEvent', 'FormData', 'Blob', 'FileReader', 'Node', 'getComputedStyle', 'URL']) {
  globalThis[key] = window[key];
}
globalThis.alert = window.alert;
globalThis.prompt = window.prompt;
globalThis.confirm = window.confirm;
globalThis.__FDB_TODAY__ = '2026-06-15';
// Simulate a site owner having configured a built-in Google Client ID
// (docs/js/oauth-config.js) so visitors get the one-click "Sign in with Google".
globalThis.__FDB_DEFAULT_CLIENT_IDS__ = { google: 'site-google-id.apps.googleusercontent.com', microsoft: '' };
// Node 20 has a global BroadcastChannel that would keep the test process alive;
// the app skips it when undefined. The storage-event path is what we exercise.
globalThis.BroadcastChannel = undefined;

// ---- stubbed fetch: static data from disk, Gmail + Graph APIs from a fake ----
const gmailSent = [];
const graphSent = [];
const fakeReplies = [
  { id: 'g1', from: 'privacy@data-axle.example', subject: 'Re: Privacy Rights Request', date: 'Mon, 15 Jun 2026', body: 'We hold no matching records about you.' },
];
const jsonResponse = (obj) => ({ ok: true, status: 200, json: async () => obj });
globalThis.fetch = async (url, options = {}) => {
  const u = String(url);
  fetchLog.push({ url: u, method: options.method || 'GET' });
  if (u.startsWith('data/')) return jsonResponse(JSON.parse(readFileSync(join(DOCS, u), 'utf8')));
  if (u.includes('gmail.googleapis.com/gmail/v1/users/me/messages/send')) { gmailSent.push(JSON.parse(options.body)); return jsonResponse({ id: 'sent-' + gmailSent.length }); }
  if (u.includes('graph.microsoft.com/v1.0/me/sendMail')) { graphSent.push(JSON.parse(options.body)); return jsonResponse({}); }
  if (u.includes('/messages?') && u.includes('maxResults')) return jsonResponse({ messages: fakeReplies.map(r => ({ id: r.id })) });
  if (u.includes('/messages/g1?format=metadata')) {
    const r = fakeReplies[0];
    return jsonResponse({ payload: { headers: [{ name: 'From', value: r.from }, { name: 'Subject', value: r.subject }, { name: 'Date', value: r.date }] } });
  }
  if (u.includes('/messages/g1?format=full')) {
    return jsonResponse({ payload: { mimeType: 'text/plain', body: { data: Buffer.from(fakeReplies[0].body, 'utf8').toString('base64url') } } });
  }
  if (u.includes('graph.microsoft.com/v1.0/me/messages?')) {
    return jsonResponse({ value: [{ id: 'm1', subject: 'Re: request', from: { emailAddress: { address: 'dpo@example.org' } }, receivedDateTime: '2026-06-15T10:00:00Z' }] });
  }
  if (u.includes('graph.microsoft.com/v1.0/me/messages/m1')) {
    return jsonResponse({ subject: 'Re: request', body: { contentType: 'html', content: '<p>Your data has been <b>deleted</b>.</p>' } });
  }
  throw new Error('Unexpected fetch: ' + u);
};

const tick = (ms = 10) => new Promise(r => setTimeout(r, ms));
const $ = (sel) => window.document.querySelector(sel);
const $$ = (sel) => [...window.document.querySelectorAll(sel)];
const click = (el) => { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })); };
const change = (el) => { el.dispatchEvent(new window.Event('change', { bubbles: true })); };
const visible = (id) => !window.document.getElementById(id).hidden;
const state = () => JSON.parse(window.localStorage.getItem('fdb_web_state') || '{}');

// Simulate the callback tab finishing OAuth in another tab: it writes the
// token to localStorage; the browser fires a storage event in this tab.
function simulateCallback(provider, token, expiresIn = 3600) {
  const key = 'fdb_auth_' + provider;
  const value = JSON.stringify({ provider, accessToken: token, obtainedAt: Date.now(), expiresAt: Date.now() + expiresIn * 1000 });
  window.localStorage.setItem(key, value);
  window.dispatchEvent(new window.StorageEvent('storage', { key, newValue: value }));
}

// ---- boot the app ----
await import(pathToFileURL(join(DOCS, 'js', 'app.js')).href + '?smoke=' + Date.now());
await tick(30);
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
assert.equal(visible('view-brokers'), true, 'moved to brokers view after setup');
assert.equal(window.document.getElementById('tabs').hidden, false, 'tabs shown after setup');
assert.equal($('#broker-place').value, 'california', 'location filter defaults to the profile location');
assert.match($('#broker-count').textContent, /only brokers for California/, 'count states the location scope');
assert.ok($$('#broker-list .broker-card').length > 500, 'broker list rendered for California');

// ---- 2. strict location filter: Europe shows only European brokers ----
$('#broker-place').value = 'eu'; change($('#broker-place'));
await tick(20);
const euCount = $$('#broker-list .broker-card').length;
assert.ok(euCount >= 60 && euCount < 160, 'EU shows a focused list, got ' + euCount);
assert.match($('#broker-count').textContent, /only brokers for European Union, Norway, Iceland or Liechtenstein/);
const euIds = $$('#broker-list input[type=checkbox]').map(i => i.value);
assert.ok(euIds.every(id => id.startsWith('more-')), 'EU list contains only European (more-*) entries');
assert.ok(!euIds.some(id => /^(ca|or|tx|app|tel)-/.test(id)), 'no US-registry, platform or carrier entries under EU');

// Europe group is wider (adds UK, Switzerland, ...)
$('#broker-place').value = 'europe'; change($('#broker-place'));
await tick(20);
const europeCount = $$('#broker-list .broker-card').length;
assert.ok(europeCount > euCount, 'Europe group adds UK/CH brokers (' + europeCount + ' > ' + euCount + ')');

// ---- 3. bulk selection (no ticking one by one) ----
click(window.document.getElementById('broker-select-all'));
await tick(20);
assert.equal(state().selection.length, europeCount, 'Select all shown selects every broker in the current filter');
assert.match($('#broker-selected-count').textContent, new RegExp('^' + europeCount + ' selected$'));
assert.match($('#broker-next').textContent, new RegExp('review letters for ' + europeCount + ' selected'));
assert.ok($$('#broker-list input[type=checkbox]').every(i => i.checked), 'all visible checkboxes are ticked');
click(window.document.getElementById('broker-clear-selection'));
await tick(20);
assert.equal(state().selection.length, 0, 'Clear selection empties it');
assert.match($('#broker-next').textContent, new RegExp('^Generate letters for all ' + europeCount + ' shown'));

// ---- 4. "Generate letters for all shown" (no selection needed) ----
$('#broker-place').value = 'california'; change($('#broker-place'));
$('#broker-type').value = 'people-search'; change($('#broker-type'));
await tick(20);
const shownPs = $$('#broker-list .broker-card').length;
assert.ok(shownPs > 20, 'people-search brokers shown for California: ' + shownPs);
click(window.document.getElementById('broker-next'));
await tick(40);
assert.equal(visible('view-letters'), true, 'letters view visible');
assert.equal(Object.keys(state().requests).length, shownPs, 'a draft is created for every broker shown');
assert.equal(state().selection.length, shownPs, 'all shown were selected for the batch');
const savedAfterBulk = window.localStorage.getItem('fdb_web_state');
assert.ok(savedAfterBulk.length < 300000, 'state stays small with on-demand bodies: ' + savedAfterBulk.length + ' bytes');
assert.equal($$('#letter-list .letter').length, 50, 'letters list is paginated (50 per page)');
assert.ok($('#letters-show-more'), 'show-more button present for large batches');
assert.match($('#letter-count').textContent, new RegExp('^' + shownPs + ' letters ready$'));
const firstRendered = $('#letter-list .letter pre').textContent;
assert.ok(firstRendered.includes('To the privacy contact at'), 'letter body is generated on demand for display');
assert.ok(firstRendered.includes('San Francisco, California, california'), 'location uses values, not keys');
assert.ok(firstRendered.includes('Reference req-'), 'letter includes its reference');
assert.ok(firstRendered.includes('Under the California Consumer Privacy Act'), 'law text present');
click($('#letters-show-more'));
await tick(20);
assert.equal($$('#letter-list .letter').length, shownPs, 'Show more reveals the rest');
assert.equal($('#letters-show-more'), null, 'show-more disappears when everything is shown');

// ---- 5. narrow the batch down to 3 brokers and check edit/skip/copy ----
click(window.document.querySelector('#tab-brokers')); await tick(50);
click(window.document.getElementById('broker-clear-selection')); await tick(10);
const psBoxes = $$('#broker-list input[type=checkbox]');
psBoxes[0].checked = true; change(psBoxes[0]);
psBoxes[1].checked = true; change(psBoxes[1]);
$('#broker-method').value = 'form'; change($('#broker-method'));
$('#broker-type').value = ''; change($('#broker-type'));
await tick(20);
const formCard = $$('#broker-list .broker-card').find(card => /📝 form/.test(card.textContent) && !/📧 email/.test(card.textContent));
assert.ok(formCard, 'a form-only broker exists in the registry');
const formBox = formCard.querySelector('input');
formBox.checked = true; change(formBox);
await tick(10);
assert.equal(state().selection.length, 3, 'three brokers selected');
$('#broker-method').value = ''; change($('#broker-method'));
click(window.document.getElementById('broker-next'));
await tick(30);
let st = state();
assert.equal(Object.keys(st.requests).length, 3, 'drafts for unselected brokers are dropped; three remain');
assert.equal($$('#letter-list .letter').length, 3, 'three drafts rendered');
const formReq = Object.values(st.requests).find(r => r.via === 'form');
assert.ok(formReq, 'form-only broker got a form request');
assert.ok(Object.values(st.requests).every(r => !r.body), 'draft bodies are not stored until edited/sent');

// revisiting does not duplicate drafts
click(window.document.querySelector('#tab-brokers')); await tick(50);
click(window.document.getElementById('broker-next')); await tick(20);
assert.equal(Object.keys(state().requests).length, 3, 'no duplicate drafts on revisit');
assert.equal($$('#letter-list .letter').length, 3);

// edit a letter; the edit is stored and survives regenerating the list
prompts.nextValue = 'EDITED BODY';
click($$('#letter-list .letter [data-act="edit"]')[0]);
await tick(10);
st = state();
const editedRef = Object.keys(st.requests).find(ref => st.requests[ref].body === 'EDITED BODY');
assert.ok(editedRef, 'edited letter body saved');
assert.ok(st.requests[editedRef].subject, 'edited letter keeps its subject snapshot');
click(window.document.querySelector('#tab-brokers')); await tick(50);
click(window.document.getElementById('broker-next')); await tick(20);
assert.equal(state().requests[editedRef].body, 'EDITED BODY', 'edit survives regenerating the list');

// skip + restore
click($$('#letter-list .letter [data-act="skip"]')[0]); await tick(10);
assert.equal(Object.values(state().requests).filter(r => r.left_out).length, 1, 'one draft skipped');
click($$('#letter-list .letter [data-act="skip"]')[0]); await tick(10);
assert.equal(Object.values(state().requests).filter(r => r.left_out).length, 0, 'skip restored');

// copy body of the second letter (generated on demand)
copied.length = 0;
click($$('#letter-list .letter [data-act="copy"]')[1]);
await tick(10);
assert.ok(copied.some(c => c.includes('To the privacy contact at')), 'copy body copied generated letter text');

// ---- 6. send view ----
click(window.document.getElementById('letters-done'));
await tick(20);
assert.equal(visible('view-send'), true, 'send view visible');
const emailDrafts = Object.values(state().requests).filter(r => r.via === 'email' && r.state === 'draft').length;
assert.equal($$('#mailto-list .broker-card').length, emailDrafts, 'mailto queue has the email drafts');
assert.equal($$('#forms-list .broker-card').length, 1, 'web form checklist has the form-only broker');
assert.ok($('#forms-list .broker-card a.btn').href.startsWith('http'), 'form has a direct link');

// mark the first email as sent (body is snapshotted)
const before = $$('#mailto-list .broker-card').length;
click($('#mailto-list .broker-card [data-act="sent"]')); await tick(10);
assert.equal($$('#mailto-list .broker-card').length, before - 1, 'marking sent removes it from queue');
const sentAll = Object.values(state().requests).filter(r => r.state === 'sent');
assert.equal(sentAll.length, 1, 'one request marked sent');
const sentReq = sentAll[0];
assert.ok(sentReq.body && sentReq.subject, 'sent request keeps a text snapshot');
if (sentReq.ref !== editedRef) assert.ok(sentReq.body.includes('Reference ' + sentReq.ref + '.'), 'sent snapshot includes its reference');

// form status: Requires ID -> refuse
click($('#forms-list .broker-card [data-act="noid"]')); await tick(10);
assert.equal(state().requests[formReq.ref].state, 'noid', 'form marked Requires ID -> refuse');
assert.ok(state().requests[formReq.ref].id_wall.includes('government identity document'));

// ---- 7. reply classifier + escalation ----
click(window.document.getElementById('tab-reply'));
await tick(10);
const sentRef = sentReq.ref;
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

$('#reply-ref').value = '';
$('#reply-text').value = `Regarding ${sentRef}: your data has been deleted.`;
click(window.document.getElementById('reply-classify')); await tick(10);
assert.equal($('#reply-heading').textContent, 'Classification: done');

// ---- 8. OAuth 2.0: new-tab sign-in, token handed back (Google + Microsoft) ----
click(window.document.getElementById('tab-send')); await tick(20);
assert.equal(visible('ch-gmail'), true);
const redirect = 'https://example.github.io/f-ck_data_brokers/oauth2callback.html';
assert.equal($('#oauth-redirect-hint').textContent, redirect, 'redirect URI is relative to the Pages subpath');
assert.equal($('#oauth-provider').value, 'google', 'Google is the default provider');
assert.equal(visible('oauth-tools'), false, 'send/scan tools hidden until connected');

// One-click mode: the site has a built-in Google Client ID, so a visitor only
// sees a "Sign in with Google" button — no Client ID field or setup steps.
assert.equal($('#oauth-advanced').open, false, 'Client ID setup stays collapsed when the site has a built-in Client ID');
assert.match($('#oauth-advanced-summary').textContent, /Use your own OAuth Client ID instead/);
assert.match($('#oauth-status').textContent, /Ready — click “Sign in with Google”/);
assert.equal(visible('oauth-signin'), true, 'one-click Sign in button visible');
assert.equal(visible('oauth-disconnect'), false, 'Disconnect hidden before connecting');
assert.equal($('#oauth-signin').textContent, 'Sign in with Google');
click(window.document.getElementById('oauth-signin')); await tick(10);
assert.equal(opened.length, 1, 'one click opens the Google sign-in tab');
assert.equal(opened[0].target, '_blank');
const oneClickUrl = new URL(opened[0].url);
assert.equal(oneClickUrl.origin + oneClickUrl.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
assert.equal(oneClickUrl.searchParams.get('client_id'), 'site-google-id.apps.googleusercontent.com', 'uses the built-in Client ID');
assert.equal(oneClickUrl.searchParams.get('redirect_uri'), redirect);
assert.equal(oneClickUrl.searchParams.get('response_type'), 'token');
assert.equal(oneClickUrl.searchParams.get('state'), 'google');
assert.ok(oneClickUrl.searchParams.get('scope').includes('gmail.send') && oneClickUrl.searchParams.get('scope').includes('gmail.readonly'));

// A visitor can still override with their own Client ID under "Advanced".
$('#oauth-client-id').value = '123-abc.apps.googleusercontent.com';
click(window.document.getElementById('oauth-save')); await tick(10);
assert.equal(window.localStorage.getItem('fdb_client_id_google'), '123-abc.apps.googleusercontent.com', 'own client ID stored per provider');
assert.match($('#oauth-status').textContent, /Client ID saved/);
assert.equal($('#oauth-advanced').open, false, 'setup stays collapsed once a Client ID is in use');
click(window.document.getElementById('oauth-signin')); await tick(10);
assert.equal(opened.length, 2, 'window.open called again');
const gAuth = new URL(opened[1].url);
assert.equal(gAuth.searchParams.get('client_id'), '123-abc.apps.googleusercontent.com', 'own Client ID overrides the built-in one');
assert.equal(gAuth.searchParams.get('redirect_uri'), redirect);
localStorage.removeItem('fdb_client_id_google'); // back to the built-in Client ID for the rest of the flow
click(window.document.getElementById('tab-send')); await tick(20);

// Callback tab finishes: token lands in localStorage, storage event reaches this tab.
simulateCallback('google', 'fake-google-token', 3600);
await tick(20);
assert.equal(visible('oauth-tools'), true, 'tools appear after the token arrives from the other tab');
assert.equal(visible('oauth-signin'), false, 'sign-in hidden once connected');
assert.equal($('#oauth-disconnect').hidden, false, 'disconnect shown');
assert.match($('#oauth-status').textContent, /Connected to Google \(Gmail\)/);
assert.match($('#oauth-status').textContent, /Session valid until/);

// send the queue through Gmail
const pending = Object.values(state().requests).filter(r => r.via === 'email' && r.state === 'draft');
assert.equal(pending.length, 1, 'one email draft pending');
$('#send-delay').value = '0';
click(window.document.getElementById('oauth-send-queue'));
await tick(80);
assert.equal(gmailSent.length, 1, 'Gmail API called for the queued email');
const rawDecoded = Buffer.from(gmailSent[0].raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
assert.ok(rawDecoded.startsWith('To: '), 'raw email has To header');
assert.ok(rawDecoded.includes('\r\nSubject: '), 'raw email has Subject header');
assert.ok(rawDecoded.includes('California Consumer Privacy Act'), 'raw email carries the letter body');
assert.match($('#oauth-send-progress').textContent, /Sent 1\/1/);
assert.equal(Object.values(state().requests).filter(r => r.via === 'email' && r.state === 'sent').length, 2, 'queued email marked sent');
assert.ok(Object.values(state().requests).filter(r => r.via === 'email').every(r => r.body && r.subject), 'sent emails keep text snapshots');

// scan via Gmail and open a matched reply
click(window.document.getElementById('oauth-scan')); await tick(80);
const scanRows = $$('#oauth-scan-result .broker-card');
assert.equal(scanRows.length, 1, 'scan lists one matching message');
click(scanRows[0].querySelector('button')); await tick(80);
assert.ok($('#reply-text').value.includes('no matching records'), 'scan opens message text');
assert.equal($('#reply-heading').textContent, 'Classification: no_record', 'scanned reply classified');

// Microsoft provider: client ID, new-tab URL, token via callback, scan
click(window.document.getElementById('tab-send')); await tick(20);
$('#oauth-provider').value = 'microsoft'; change($('#oauth-provider')); await tick(20);
assert.equal(state().oauthProvider, 'microsoft', 'provider choice saved');
assert.equal($('#oauth-client-id').value, '', 'Microsoft has its own client ID');
assert.match($('#oauth-client-id').placeholder, /xxxx-xxxx/);
assert.match($('#oauth-steps').textContent, /Microsoft Entra ID/);
// No built-in Microsoft Client ID here: the setup section opens and asks for one.
assert.equal($('#oauth-advanced').open, true, 'setup opens when no Client ID is available for this provider');
assert.match($('#oauth-status').textContent, /Paste your OAuth Client ID below/);
assert.equal(visible('oauth-signin'), false, 'sign-in hidden until a Client ID is available');
$('#oauth-client-id').value = 'ms-client-id';
click(window.document.getElementById('oauth-save')); await tick(10);
assert.equal(window.localStorage.getItem('fdb_client_id_microsoft'), 'ms-client-id');
assert.equal($('#oauth-advanced').open, false, 'setup collapses after saving');
click(window.document.getElementById('oauth-signin')); await tick(10);
assert.equal(opened.length, 3, 'Microsoft sign-in opened in a new tab');
const mAuth = new URL(opened[2].url);
assert.equal(mAuth.origin + mAuth.pathname, 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize');
assert.equal(mAuth.searchParams.get('state'), 'microsoft');
assert.equal(mAuth.searchParams.get('response_type'), 'token');
assert.ok(mAuth.searchParams.get('scope').includes('Mail.Send') && mAuth.searchParams.get('scope').includes('Mail.Read'));
simulateCallback('microsoft', 'fake-ms-token', 3600);
await tick(20);
assert.match($('#oauth-status').textContent, /Connected to Microsoft \(Outlook \/ Hotmail\)/);
assert.equal(visible('oauth-tools'), true);
click(window.document.getElementById('oauth-scan')); await tick(80);
const msRows = $$('#oauth-scan-result .broker-card');
assert.equal(msRows.length, 1, 'Microsoft scan lists a message');
assert.equal(msRows[0].querySelector('.name').textContent, 'dpo@example.org');
click(msRows[0].querySelector('button')); await tick(80);
assert.equal($('#reply-heading').textContent, 'Classification: done', 'Microsoft reply opened and classified');

// queue a new email draft and send it through Microsoft Graph
click(window.document.querySelector('#tab-brokers')); await tick(50);
click(window.document.getElementById('broker-clear-selection')); await tick(10);
$('#broker-place').value = 'california'; change($('#broker-place'));
$('#broker-type').value = ''; change($('#broker-type'));
$('#broker-method').value = 'email'; change($('#broker-method'));
$('#broker-search').value = 'data axle'; $('#broker-search').dispatchEvent(new window.Event('input', { bubbles: true }));
await tick(20);
const axleBox = $$('#broker-list input[type=checkbox]').find(i => i.value === 'ca-1024');
assert.ok(axleBox, 'ca-1024 found by search');
axleBox.checked = true; change(axleBox);
click(window.document.getElementById('broker-next')); await tick(30);
click(window.document.getElementById('letters-done')); await tick(20);
click(window.document.getElementById('tab-send')); await tick(20);
assert.equal($('#oauth-provider').value, 'microsoft', 'Microsoft stays selected');
$('#send-delay').value = '0';
click(window.document.getElementById('oauth-send-queue')); await tick(80);
assert.equal(graphSent.length, 1, 'Microsoft Graph sendMail called for the queued email');
assert.match(graphSent[0].message.subject, /California Consumer Privacy Act/);
assert.ok(graphSent[0].message.body.content.includes('Reference req-'));
assert.ok(graphSent[0].message.toRecipients[0].emailAddress.address.endsWith('@data-axle.com'), 'recipient is the broker email from the registry');
assert.equal(state().requests[Object.keys(state().requests).find(ref => state().requests[ref].broker === 'ca-1024')].state, 'sent');

// disconnect
click(window.document.getElementById('oauth-disconnect')); await tick(10);
assert.equal(visible('oauth-tools'), false, 'tools hidden after disconnect');
assert.equal(window.localStorage.getItem('fdb_auth_microsoft'), null, 'Microsoft token removed');

// expired session is not usable
$('#oauth-provider').value = 'google'; change($('#oauth-provider')); await tick(20);
assert.match($('#oauth-status').textContent, /Connected to Google \(Gmail\)/, 'Google session still connected independently of Microsoft');
simulateCallback('google', 'expired-token', -10);
await tick(20);
assert.equal(visible('oauth-tools'), false, 'expired token does not enable send/scan');
assert.match($('#oauth-status').textContent, /session expired/i);

// ---- 9. settings ----
click(window.document.getElementById('tab-settings')); await tick(10);
assert.match($('#settings-info').textContent, /1 profile/);
click(window.document.getElementById('btn-export')); await tick(10);
assert.ok(window.localStorage.getItem('fdb_web_state').length > 100);
$('#set-avoid-apps').checked = true; change($('#set-avoid-apps'));
assert.equal(state().avoid_apps, true, 'setting saved');

const realAlerts = alerts.filter(a => !/Profile saved/.test(a));
assert.deepEqual(realAlerts, [], 'unexpected alerts: ' + JSON.stringify(realAlerts));

// ---- 10. oauth2callback.html: token in hash -> stored in localStorage, URL cleaned ----
const cbHtml = readFileSync(join(DOCS, 'oauth2callback.html'), 'utf8');
const cbUrl = 'https://example.github.io/f-ck_data_brokers/oauth2callback.html';
const cbDom = new JSDOM(cbHtml, {
  url: cbUrl + '#access_token=cb-token&expires_in=1200&state=microsoft&token_type=Bearer',
  runScripts: 'dangerously',
});
await tick(30);
const cbRec = JSON.parse(cbDom.window.localStorage.getItem('fdb_auth_microsoft') || 'null');
assert.ok(cbRec, 'callback page stored the token');
assert.equal(cbRec.accessToken, 'cb-token');
assert.equal(cbRec.provider, 'microsoft');
assert.ok(cbRec.expiresAt > Date.now() + 1000 * 1000, 'expiry derived from expires_in');
assert.match(cbDom.window.document.getElementById('ok').textContent, /Connected to Microsoft/);
assert.equal(cbDom.window.location.hash, '', 'token removed from the address bar');
cbDom.window.close();

const errDom = new JSDOM(cbHtml, { url: cbUrl + '#error=access_denied&error_description=User+denied&state=google', runScripts: 'dangerously' });
await tick(20);
assert.equal(errDom.window.localStorage.getItem('fdb_auth_google'), null, 'no token stored on error');
assert.match(errDom.window.document.getElementById('err').textContent, /Sign-in failed: access_denied/);
errDom.window.close();

console.log('DOM smoke test PASSED:', {
  dataFilesLoaded: fetchLog.filter(f => f.url.startsWith('data/')).length,
  euBrokers: euCount, europeBrokers: europeCount, peopleSearch: shownPs,
  requests: Object.keys(state().requests).length,
  gmailSent: gmailSent.length, graphSent: graphSent.length,
  oauthTabsOpened: opened.length,
});
// Stop the app's auth-polling timer so Node can exit.
window.close();
