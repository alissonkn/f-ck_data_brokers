// Client-side unit tests for the f-ck_data_brokers static web app.
// Runs under Node with a localStorage stub; imports the real ESM modules.
import assert from 'node:assert';

// Stub localStorage (not present in Node)
const store = {};
global.localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; },
  clear: () => { Object.keys(store).forEach(k => delete store[k]); },
};

// Stub crypto.getRandomValues if needed (Node has it globally)
if (!global.crypto) global.crypto = {};
if (!global.crypto.getRandomValues) global.crypto.getRandomValues = (buf) => {
  for (let i = 0; i < buf.length; i++) buf[i] = Math.floor(Math.random() * 256);
};

import { firstLetter, answerLetter, finalNotice, reminderLetter } from '../js/letters.js';
import { loadState, saveState, setProfile, wipeState, exportBackup, importBackup,
  newRef, getRequest, addRequest, updateRequest, allRequests } from '../js/state.js';
import { classify } from '../js/classify.js';

const profile = {
  name: 'Ada Example', email: 'ada@example.com', email2: 'ada.old@example.com',
  city: 'San Francisco', region: 'California', country: 'california', place: 'california',
  reply_only: false,
};
const broker = {
  id: 'ca-1024', name: 'Data Axle Inc.', email: 'privacy@example.com',
  website: 'https://www.data-axle.example', rights_url: 'https://www.data-axle.example',
  source: 'california registry', category: 'marketing', optout_methods: ['email'], only: [],
  business: false,
};
const law = 'ccpa';
const ref = 'req-abcd1234';

async function main(){
  // --- letter generation ---
  const letter = firstLetter(profile, broker, law, ref, null);
  assert.ok(letter.subject.includes('California Consumer Privacy Act'), 'subject names CCPA');
  assert.ok(letter.body.includes('Data Axle'), 'body names broker');
  assert.ok(letter.body.includes('Under the California Consumer Privacy Act'), 'body quotes CCPA law text');
  assert.ok(letter.body.includes('Ada Example'), 'body includes name');
  assert.ok(letter.body.includes('ada@example.com'), 'body includes email');
  assert.ok(letter.body.includes('Reference ' + ref), 'body includes reference');
  assert.ok(!/phone number|date of birth|street number/.test(letter.body.toLowerCase()), 'no phone/DOB/street collected');
  assert.ok(letter.body.includes('Delete matching personal information'), 'broker ask present');

  // platform letter produces a valid letter
  const plat = { ...broker, id: 'app-google', name: 'Google', category: 'platform', request_subject: '' };
  const platLetter = firstLetter(profile, plat, 'us_other', 'req-x', undefined);
  assert.ok(platLetter.body.includes('privacy contact at Google'), 'platform letter names broker');

  // answer letter (counter-letter)
  const request = { ref, sent_at: '2026-01-01', subject: 'Privacy Request' };
  const ans = answerLetter(profile, broker, law, request, 'refused');
  assert.ok(ans.body.includes('You have declined this request'), 'refused answer');
  assert.ok(ans.body.includes("California's regulations (11 CCR section 7026)"), 'CCPA opt-out clause');

  // final notice (7-day)
  const fn = finalNotice(profile, broker, law, request);
  assert.ok(fn.body.includes('California Privacy Protection Agency'), 'regulator named');
  assert.ok(fn.subject.startsWith('Re: '), 'final notice subject');

  // --- state serialization round-trip ---
  localStorage.clear();
  const empty = loadState();
  assert.equal(empty.profile, null, 'empty state has no profile');
  setProfile(empty, profile);
  assert.equal(loadState().profile.name, 'Ada Example', 'profile persisted');
  const s = loadState();
  addRequest(s, { ref, broker: 'ca-1024', subject: 'S', body: 'B', state: 'draft' });
  assert.equal(getRequest(s, ref).subject, 'S', 'request stored');
  const json = exportBackup(s);
  const parsed = JSON.parse(json);
  assert.equal(parsed.version, 1, 'backup has version');
  const s2 = loadState(); // fresh read
  importBackup(s2, json);
  assert.equal(s2.profile.name, 'Ada Example', 'import restores profile');
  wipeState();
  assert.equal(loadState().profile, null, 'wipe clears profile');

  // newRef format
  const r = newRef();
  assert.ok(/^req-[0-9a-f]{8}$/.test(r), 'ref format: ' + r);

  // --- classifier ---
  assert.equal(classify('Your data has been deleted.').kind, 'done', 'done');
  assert.equal(classify('We hold no matching records for you.').kind, 'no_record', 'no_record');
  assert.equal(classify('Please send a copy of your government-issued ID.').kind, 'wants_id', 'wants_id');
  assert.equal(classify('Please use our privacy request form.').kind, 'use_form', 'use_form');
  assert.equal(classify('We require additional details including your date of birth.').kind, 'wants_details', 'wants_details');
  assert.equal(classify('Your request is declined and cannot be processed.').kind, 'refused', 'refused');
  assert.equal(classify('Thank you, we received your request.').kind, 'received', 'received');
  assert.equal(classify('Delivery status notification: undeliverable.').kind, 'bounced', 'bounced');
  assert.equal(classify('Hello, thanks for writing.').kind, 'unclear', 'unclear default');

  console.log('ALL TESTS PASSED');
}
main().catch((e) => { console.error(e); process.exit(1); });
