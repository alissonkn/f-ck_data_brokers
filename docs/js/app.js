// f-ck data brokers — static web app (client-side only).
// Everything the user enters stays in this browser's localStorage. The only
// outbound requests are: loading the static broker data files, and (only after
// the user connects their own Gmail client ID and authorizes) Google's OAuth
// and Gmail APIs.
import { PLACES } from '../data/laws.js';
import { classify, MEANING } from './classify.js';
import { loadBrokers, filterBrokers, BROKER_TYPES, OPTOUT_METHODS } from './brokers.js';
import { loadState, saveState, setProfile, wipeState, exportBackup, importBackup,
  isSetup, getRequest, addRequest, updateRequest, setRequestState, allRequests,
  unsentMail, newRef } from './state.js';
import { firstLetter, answerLetter, finalNotice, ID_WALL } from './letters.js';

const GMAIL_CID_KEY = 'fdb_gmail_client_id';
const GMAIL_TOKEN_KEY = 'fdb_gmail_token';
const ANSWER_KINDS = new Set(['form_broken', 'form_details', 'use_form', 'wants_id', 'wants_details', 'refused']);

const state = loadState();
let brokers = [];
let brokersLoaded = false;
let selectedIds = Array.isArray(state.selection) ? state.selection.slice() : [];

const el = id => document.getElementById(id);
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brokerById = (id) => brokers.find(b => b.id === id) || null;
const lawOf = () => {
  const p = state.profile;
  return (p && PLACES[p.place] && PLACES[p.place][1]) || 'policy';
};

function status(msg, bad) {
  const s = el('status');
  if (!s) return;
  s.textContent = msg || '';
  s.className = 'status' + (bad ? ' status-bad' : '');
}

// ---------- navigation ----------
function showView(id) {
  document.querySelectorAll('.view').forEach(v => { v.hidden = true; });
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  const view = el('view-' + id);
  if (view) view.hidden = false;
  const tab = el('tab-' + id);
  if (tab) tab.classList.add('active');
}
function nav() { el('tabs').hidden = !isSetup(state); }

async function go(id) {
  el('tabs').hidden = false;
  showView(id);
  if (id === 'brokers') await loadBrokerView();
  else if (id === 'letters') renderLetters();
  else if (id === 'send') renderSend();
  else if (id === 'settings') renderSettings();
}

// ---------- setup ----------
function renderCountries() {
  const sel = el('setup-country');
  const labels = {
    'california': 'California (US)', 'colorado': 'Colorado (US)', 'connecticut': 'Connecticut (US)',
    'delaware': 'Delaware (US)', 'indiana': 'Indiana (US)', 'iowa': 'Iowa (US)', 'kentucky': 'Kentucky (US)',
    'maryland': 'Maryland (US)', 'minnesota': 'Minnesota (US)', 'montana': 'Montana (US)',
    'nebraska': 'Nebraska (US)', 'new_hampshire': 'New Hampshire (US)', 'new_jersey': 'New Jersey (US)',
    'oregon': 'Oregon (US)', 'rhode_island': 'Rhode Island (US)', 'tennessee': 'Tennessee (US)',
    'texas': 'Texas (US)', 'utah': 'Utah (US)', 'virginia': 'Virginia (US)', 'us_other': 'Another US state',
  };
  sel.innerHTML = '';
  for (const key of Object.keys(PLACES)) {
    const o = document.createElement('option');
    o.value = key;
    o.textContent = labels[key] || PLACES[key][0];
    sel.appendChild(o);
  }
  if (state.profile && state.profile.place) sel.value = state.profile.place;
}
function fillSetupForm() {
  const p = state.profile;
  if (!p) return;
  const f = el('setup-form');
  for (const key of ['name', 'email', 'email2', 'city', 'region', 'alias_domain']) {
    if (f.elements[key] && p[key] !== undefined) f.elements[key].value = p[key] || '';
  }
  if (f.elements.reply_only) f.elements.reply_only.checked = !!p.reply_only;
  if (f.elements.country && p.place) f.elements.country.value = p.place;
}
el('setup-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const fd = new FormData(ev.target);
  const profile = {
    name: String(fd.get('name') || '').trim(),
    email: String(fd.get('email') || '').trim(),
    city: String(fd.get('city') || '').trim(),
    region: String(fd.get('region') || '').trim(),
    country: String(fd.get('country') || '').trim(),
    place: String(fd.get('country') || '').trim(),
    reply_only: fd.get('reply_only') === 'on',
  };
  const email2 = String(fd.get('email2') || '').trim();
  if (email2) profile.email2 = email2;
  const alias = String(fd.get('alias_domain') || '').trim().toLowerCase().replace(/^@/, '');
  if (alias) profile.alias_domain = alias;
  if (!profile.name) { alert('Enter your full legal name.'); return; }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(profile.email)) { alert('That does not look like an email address.'); return; }
  if (email2 && email2.split(',').map(a => a.trim().toLowerCase()).includes(profile.email.toLowerCase())) {
    alert('The other email has to be different from the first one.'); return;
  }
  if (profile.reply_only && !email2) { alert('An address used only for privacy requests needs the address brokers know as the other email.'); return; }
  if (!PLACES[profile.place]) { alert('Choose where you live.'); return; }
  if (alias && !/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(alias)) { alert('That does not look like a domain, such as optout.example.com.'); return; }
  setProfile(state, profile);
  status('Profile saved.');
  nav();
  await go('brokers');
});

// ---------- brokers ----------
async function ensureBrokers() {
  if (brokersLoaded) return;
  status('Loading broker registry…');
  brokers = await loadBrokers();
  brokersLoaded = true;
  status('');
}
async function loadBrokerView() {
  try { await ensureBrokers(); }
  catch (e) { status('Could not load the broker data: ' + e.message, true); return; }
  const typeSel = el('broker-type');
  if (typeSel.options.length <= 1) {
    typeSel.innerHTML = '<option value="">All types</option>' + Object.keys(BROKER_TYPES).map(t => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join('');
    el('broker-place').innerHTML = '<option value="">All locations</option>' + Object.keys(PLACES).map(k => `<option value="${escapeHtml(k)}">${escapeHtml(PLACES[k][0])}</option>`).join('');
    el('broker-method').innerHTML = '<option value="">All opt-out methods</option>' + Object.entries(OPTOUT_METHODS).map(([k, v]) => `<option value="${k}">${escapeHtml(v)}</option>`).join('');
  }
  renderBrokerList();
}
function renderBrokerList() {
  const filtered = filterBrokers(brokers, {
    query: el('broker-search').value, type: el('broker-type').value, place: el('broker-place').value,
    method: el('broker-method').value, includeBusiness: el('broker-business').checked,
    onlyRegistered: el('broker-registered').checked, skipIds: state.skip || [],
  });
  el('broker-count').textContent = `${filtered.length} broker${filtered.length !== 1 ? 's' : ''}`;
  const grid = el('broker-list');
  grid.innerHTML = '';
  const included = new Set(selectedIds);
  const frag = document.createDocumentFragment();
  for (const b of filtered) {
    const card = document.createElement('div');
    card.className = 'broker-card';
    const methods = b.optout_methods.map(m => `<span class="tag">${m === 'email' ? '📧 email' : '📝 form'}</span>`).join('');
    card.innerHTML = `
      <label style="display:flex;align-items:flex-start;gap:8px">
        <input type="checkbox" value="${escapeHtml(b.id)}" ${included.has(b.id) ? 'checked' : ''} style="margin-top:2px">
        <div style="flex:1">
          <div class="name">${escapeHtml(b.name)}</div>
          <div class="src">${escapeHtml(b.source)}</div>
          <div>${methods}</div>
          ${b.business ? '<div style="color:#d97706;font-size:12px">Sells work contacts</div>' : ''}
        </div>
      </label>`;
    card.querySelector('input').addEventListener('change', (e) => {
      if (e.target.checked) { if (!selectedIds.includes(b.id)) selectedIds.push(b.id); }
      else selectedIds = selectedIds.filter(x => x !== b.id);
      state.selection = selectedIds.slice();
      saveState(state);
    });
    frag.appendChild(card);
  }
  grid.appendChild(frag);
}
el('broker-search').addEventListener('input', renderBrokerList);
el('broker-type').addEventListener('change', renderBrokerList);
el('broker-place').addEventListener('change', renderBrokerList);
el('broker-method').addEventListener('change', renderBrokerList);
el('broker-business').addEventListener('change', renderBrokerList);
el('broker-registered').addEventListener('change', renderBrokerList);
el('broker-next').addEventListener('click', () => {
  if (selectedIds.length === 0) { alert('Select at least one broker.'); return; }
  generateLetters();
  showView('letters');
});

// ---------- letters ----------
const draftRequests = () => allRequests(state).filter(r => r.state === 'draft' && !r.sent_at);

// Create drafts for the selected brokers without duplicating existing drafts
// (so edits and skips survive, and revisiting the view never creates copies).
function generateLetters() {
  const includePlatforms = el('letter-platforms').checked;
  const toWrite = brokers.filter(b => selectedIds.includes(b.id) && (includePlatforms || !b.id.startsWith('app-')));
  for (const r of draftRequests()) {
    if (!toWrite.some(b => b.id === r.broker)) delete state.requests[r.ref];
  }
  const have = new Set(draftRequests().map(r => r.broker));
  for (const b of toWrite) {
    if (have.has(b.id)) continue;
    const ref = newRef();
    const everything = b.id.startsWith('app-') ? false : null; // platforms keep the account by default
    const letter = firstLetter(state.profile, b, lawOf(), ref, everything);
    addRequest(state, {
      ref, broker: b.id, brokerName: b.name, subject: letter.subject, body: letter.body,
      state: 'draft', via: b.email ? 'email' : 'form',
      created_at: new Date().toISOString(), sent_at: null, answers: [],
    });
  }
  saveState(state);
  renderLetters();
}

function renderLetters() {
  const list = el('letter-list');
  list.innerHTML = '';
  const includePlatforms = el('letter-platforms').checked;
  let drafts = draftRequests().filter(r => includePlatforms || !r.broker.startsWith('app-'));
  if (selectedIds.length) drafts = drafts.filter(r => selectedIds.includes(r.broker));
  el('letter-count').textContent = `${drafts.length} letter${drafts.length !== 1 ? 's' : ''} ready`;
  if (drafts.length === 0) {
    list.innerHTML = '<p class="muted">No draft letters yet. Pick brokers in the Brokers tab, then click “Next: review letters”.</p>';
    return;
  }
  for (const r of drafts) {
    const card = document.createElement('div');
    card.className = 'letter';
    card.dataset.ref = r.ref;
    card.innerHTML = `
      <div class="ref">${escapeHtml(r.ref)} &mdash; ${escapeHtml(r.brokerName)} &middot; ${r.via === 'form' ? 'web form' : 'email'}${r.left_out ? ' &middot; <b>skipped</b>' : ''}</div>
      <div class="subject">${escapeHtml(r.subject)}</div>
      <div class="letter-actions">
        <button class="btn smallbtn" data-act="copy">Copy body</button>
        <button class="btn smallbtn" data-act="edit">Edit</button>
        <button class="btn smallbtn" data-act="skip">${r.left_out ? 'Restore' : 'Skip'}</button>
      </div>
      <pre>${escapeHtml(r.body)}</pre>`;
    card.querySelector('[data-act="copy"]').addEventListener('click', () => copyText(r.body, 'Letter copied.'));
    card.querySelector('[data-act="edit"]').addEventListener('click', () => {
      const next = prompt('Edit letter body:', r.body);
      if (next !== null) { updateRequest(state, r.ref, { body: next }); renderLetters(); }
    });
    card.querySelector('[data-act="skip"]').addEventListener('click', () => {
      updateRequest(state, r.ref, { left_out: !r.left_out });
      renderLetters();
    });
    list.appendChild(card);
  }
}
el('letter-platforms').addEventListener('change', () => {
  if (selectedIds.length) generateLetters(); else renderLetters();
});
el('letters-done').addEventListener('click', () => go('send'));

function copyText(text, okMessage) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => status(okMessage), () => window.prompt('Copy this:', text));
  } else {
    window.prompt('Copy this:', text);
  }
}

// ---------- send: Gmail / mailto / forms ----------
function renderSend() {
  const cid = localStorage.getItem(GMAIL_CID_KEY) || '';
  const authed = !!localStorage.getItem(GMAIL_TOKEN_KEY);
  el('gmail-client-id').value = cid;
  el('gmail-oauth').hidden = !cid || authed;      // show "Sign in with Google" until authorized
  el('gmail-send').hidden = !(cid && authed);
  el('gmail-inbox').hidden = !(cid && authed);
  el('gmail-auth-status').textContent = authed ? 'Authorized with Gmail.'
    : (cid ? 'Client ID saved. Click “Sign in with Google & authorize”.' : '');
  const redirectHint = el('gmail-redirect-hint');
  if (redirectHint) redirectHint.textContent = new URL('oauth2callback.html', location.href).href;
  renderMailto();
  renderForms();
}
el('gmail-copy-redirect').addEventListener('click', () => {
  copyText(new URL('oauth2callback.html', location.href).href, 'Redirect URI copied.');
});

function renderMailto() {
  const list = el('mailto-list');
  list.innerHTML = '';
  const items = unsentMail(state).filter(i => i.via === 'email');
  if (items.length === 0) { list.innerHTML = '<p class="muted">No emails waiting to be sent.</p>'; return; }
  for (const it of items) {
    const r = getRequest(state, it.ref);
    const b = brokerById(r.broker);
    const to = (b && b.email) || '';
    const href = `mailto:${encodeURIComponent(to).replace(/%40/g, '@')}?subject=${encodeURIComponent(r.subject)}&body=${encodeURIComponent(r.body)}`;
    const card = document.createElement('div');
    card.className = 'broker-card';
    card.innerHTML = `
      <div class="name">${escapeHtml(r.brokerName)}</div>
      <div class="src">To: ${escapeHtml(to || '(no email on file)')}</div>
      <div class="src">${escapeHtml(r.subject)}</div>
      <div class="actions" style="margin-top:8px">
        ${to ? `<a class="btn smallbtn" href="${escapeHtml(href)}">Open mail client</a>` : ''}
        <button class="btn smallbtn" data-act="to">Copy recipient</button>
        <button class="btn smallbtn" data-act="subject">Copy subject</button>
        <button class="btn smallbtn" data-act="body">Copy body</button>
        <button class="btn smallbtn" data-act="sent">Mark sent</button>
      </div>`;
    card.querySelector('[data-act="to"]').addEventListener('click', () => copyText(to, 'Recipient copied.'));
    card.querySelector('[data-act="subject"]').addEventListener('click', () => copyText(r.subject, 'Subject copied.'));
    card.querySelector('[data-act="body"]').addEventListener('click', () => copyText(r.body, 'Body copied.'));
    card.querySelector('[data-act="sent"]').addEventListener('click', () => {
      updateRequest(state, r.ref, { state: 'sent', sent_at: new Date().toISOString().slice(0, 10) });
      status('Marked as sent.');
      renderMailto();
    });
    list.appendChild(card);
  }
}

function renderForms() {
  const list = el('forms-list');
  list.innerHTML = '';
  const items = unsentMail(state).filter(i => i.via === 'form');
  if (items.length === 0) { list.innerHTML = '<p class="muted">No web forms waiting. (Brokers with a privacy email are handled in the Manual email queue.)</p>'; return; }
  for (const it of items) {
    const r = getRequest(state, it.ref);
    const b = brokerById(r.broker);
    const formLink = b ? (b.rights_url || b.website || '') : '';
    const card = document.createElement('div');
    card.className = 'broker-card';
    card.innerHTML = `
      <div class="name">${escapeHtml(r.brokerName)}</div>
      <div class="src">${escapeHtml(formLink)}</div>
      <div class="actions" style="margin-top:8px">
        ${/^https?:\/\//i.test(formLink) ? `<a class="btn smallbtn" href="${escapeHtml(formLink)}" target="_blank" rel="noopener noreferrer">Open form</a>` : ''}
        <button class="btn smallbtn" data-act="copy">Copy details</button>
        <button class="btn smallbtn" data-act="submitted">Submitted</button>
        <button class="btn smallbtn" data-act="broken">Form broken</button>
        <button class="btn smallbtn" data-act="noid">Requires ID → refuse</button>
      </div>`;
    card.querySelector('[data-act="copy"]').addEventListener('click', () => {
      const p = state.profile;
      const text = `Name: ${p.name}\nEmail: ${p.email}\n${p.email2 ? 'Other emails: ' + p.email2 + '\n' : ''}Location: ${[p.city, p.region, p.country].filter(Boolean).join(', ')}\n\n---\n${r.body}`;
      copyText(text, 'Details copied.');
    });
    card.querySelector('[data-act="submitted"]').addEventListener('click', () => formStatus(r.ref, 'submitted'));
    card.querySelector('[data-act="broken"]').addEventListener('click', () => formStatus(r.ref, 'broken'));
    card.querySelector('[data-act="noid"]').addEventListener('click', () => formStatus(r.ref, 'noid'));
    list.appendChild(card);
  }
}

function formStatus(ref, action) {
  const r = getRequest(state, ref);
  if (!r) return;
  if (action === 'submitted') {
    updateRequest(state, ref, { state: 'submitted', sent_at: new Date().toISOString().slice(0, 10) });
  } else if (action === 'broken') {
    const b = brokerById(r.broker) || { name: r.brokerName, category: '', regional: false };
    const ans = answerLetter(state.profile, b, lawOf(), r, 'form_broken');
    updateRequest(state, ref, { answer: ans, state: 'answered' });
  } else if (action === 'noid') {
    updateRequest(state, ref, { state: 'noid', id_wall: ID_WALL });
  }
  renderForms();
  status('Form status updated.');
}

// ---------- Gmail OAuth 2.0 (browser, user's own client ID) ----------
el('gmail-setup').addEventListener('click', () => {
  const cid = el('gmail-client-id').value.trim();
  if (!cid) { alert('Paste your Google Cloud OAuth Client ID first.'); return; }
  localStorage.setItem(GMAIL_CID_KEY, cid);
  renderSend();
  status('Client ID saved in this browser.');
});
el('gmail-auth').addEventListener('click', () => {
  const cid = localStorage.getItem(GMAIL_CID_KEY);
  if (!cid) { alert('Save a Client ID first.'); return; }
  const redirect = new URL('oauth2callback.html', location.href).href;
  const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: cid, redirect_uri: redirect, response_type: 'token',
    scope: 'https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly',
    prompt: 'consent',
  }).toString();
  const w = window.open(url, 'gmail-auth', 'width=600,height=720');
  if (!w) { alert('Popup blocked — allow popups for this page and try again.'); return; }
  const poll = setInterval(() => {
    try { if (w.closed) { clearInterval(poll); renderSend(); } } catch (e) { /* ignore */ }
  }, 800);
});
window.handleGmailCallback = (token) => {
  if (token) localStorage.setItem(GMAIL_TOKEN_KEY, token);
  renderSend();
  status('Gmail authorized.');
};

function base64Bytes(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}
function base64Url(text) {
  return base64Bytes(new TextEncoder().encode(text)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function buildRawEmail(to, subject, body) {
  const ascii = /^[\x20-\x7E]*$/.test(subject);
  const subjectHeader = ascii ? subject : '=?UTF-8?B?' + base64Bytes(new TextEncoder().encode(subject)) + '?=';
  return ['To: ' + to, 'Subject: ' + subjectHeader, 'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: 8bit', '', body].join('\r\n');
}

el('gmail-send-queue').addEventListener('click', async () => {
  const token = localStorage.getItem(GMAIL_TOKEN_KEY);
  if (!token) { alert('Authorize Gmail first.'); return; }
  const delay = Math.max(0, parseInt(el('gmail-delay').value || '3', 10) || 0);
  const items = unsentMail(state).filter(i => i.via === 'email');
  const progress = el('gmail-progress');
  if (items.length === 0) { progress.textContent = 'Nothing queued.'; return; }
  el('gmail-send-queue').disabled = true;
  let done = 0;
  try {
    for (const it of items) {
      const r = getRequest(state, it.ref);
      const b = brokerById(r.broker);
      const to = (b && b.email) || '';
      if (!to) { progress.textContent = `Skipped ${r.brokerName}: no email on file.`; continue; }
      progress.textContent = `Sending ${done + 1}/${items.length}: ${r.brokerName}…`;
      try {
        const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
          body: JSON.stringify({ raw: base64Url(buildRawEmail(to, r.subject, r.body)) }),
        });
        if (!res.ok) throw new Error('Gmail API HTTP ' + res.status);
        updateRequest(state, it.ref, { state: 'sent', sent_at: new Date().toISOString().slice(0, 10) });
        done++;
        progress.textContent = `Sent ${done}/${items.length}.`;
      } catch (e) {
        progress.textContent = `Stopped at ${r.brokerName}: ${e.message}`;
        break;
      }
      if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay * 1000));
    }
  } finally {
    el('gmail-send-queue').disabled = false;
    renderMailto();
  }
});

function gmailTextFromPayload(payload) {
  if (!payload) return '';
  if (payload.mimeType === 'text/plain' && payload.body && payload.body.data) {
    const bin = atob(payload.body.data.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }
  for (const part of payload.parts || []) {
    const text = gmailTextFromPayload(part);
    if (text) return text;
  }
  if (payload.body && payload.body.data) {
    const bin = atob(payload.body.data.replace(/-/g, '+').replace(/_/g, '/'));
    return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
  }
  return '';
}

el('gmail-scan').addEventListener('click', async () => {
  const token = localStorage.getItem(GMAIL_TOKEN_KEY);
  const box = el('gmail-scan-result');
  box.textContent = 'Scanning Inbox and Spam…';
  try {
    const q = encodeURIComponent('(from:(privacy OR dpo OR gdpr OR ccpa OR dsar OR optout OR opt-out OR removal) OR subject:(privacy OR deletion OR "data request")) in:anywhere');
    const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=15&q=' + q, { headers: { Authorization: 'Bearer ' + token } });
    if (!res.ok) throw new Error('Gmail API HTTP ' + res.status);
    const data = await res.json();
    const msgs = data.messages || [];
    box.innerHTML = '';
    if (msgs.length === 0) { box.textContent = 'No broker replies found.'; return; }
    const note = document.createElement('p'); note.className = 'muted';
    note.textContent = `${msgs.length} matching message${msgs.length !== 1 ? 's' : ''}. Choose one to classify below.`;
    box.appendChild(note);
    for (const m of msgs) {
      const metaRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/' + encodeURIComponent(m.id) + '?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date', { headers: { Authorization: 'Bearer ' + token } });
      const meta = await metaRes.json();
      const headers = Object.fromEntries((meta.payload && meta.payload.headers || []).map(h => [h.name.toLowerCase(), h.value]));
      const row = document.createElement('div');
      row.className = 'broker-card';
      row.innerHTML = `
        <div class="name">${escapeHtml(headers.from || '(unknown sender)')}</div>
        <div class="src">${escapeHtml(headers.subject || '')} &middot; ${escapeHtml(headers.date || '')}</div>
        <div class="actions" style="margin-top:8px"><button class="btn smallbtn">Open &amp; classify</button></div>`;
      row.querySelector('button').addEventListener('click', async () => {
        const fullRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/' + encodeURIComponent(m.id) + '?format=full', { headers: { Authorization: 'Bearer ' + token } });
        const full = await fullRes.json();
        const text = gmailTextFromPayload(full.payload) || headers.subject || '';
        el('reply-text').value = text;
        el('reply-ref').value = detectRef(text);
        showView('reply');
        el('reply-classify').click();
      });
      box.appendChild(row);
    }
  } catch (e) {
    box.textContent = 'Scan failed: ' + e.message;
  }
});

// ---------- replies ----------
function detectRef(text) {
  const m = String(text || '').match(/req-[0-9a-f]{8}/);
  return m ? m[0] : '';
}

el('reply-classify').addEventListener('click', () => {
  const text = el('reply-text').value;
  const ref = (el('reply-ref').value || detectRef(text) || '').trim();
  const r = ref ? getRequest(state, ref) : null;
  const result = classify(text);
  const box = el('reply-result');
  box.hidden = false;
  el('reply-heading').textContent = `Classification: ${result.kind}`;
  el('reply-meaning').textContent = MEANING[result.kind] || '';
  const actions = el('reply-actions');
  actions.innerHTML = '';
  const add = (label, fn) => {
    const b = document.createElement('button');
    b.className = 'btn'; b.textContent = label; b.addEventListener('click', fn);
    actions.appendChild(b);
  };
  const why = text.trim().length === 0 ? 'Paste the reply text first.' : '';
  if (why) { el('reply-meaning').textContent = why; return; }
  if (!r) {
    if (ref) add('Copy note', () => copyText(`No local request matches ${ref}.`, 'Copied.'));
    add('Copy classification', () => copyText(`${result.kind}\n${MEANING[result.kind] || ''}`, 'Copied.'));
    return;
  }
  const b = brokerById(r.broker) || { name: r.brokerName, category: '' };
  const law = lawOf();
  if (ANSWER_KINDS.has(result.kind)) {
    add('Generate counter-letter (copies it)', () => {
      const ans = answerLetter(state.profile, b, law, r, result.kind);
      const out = `Subject: ${ans.subject}\n\n${ans.body}`;
      copyText(out, 'Counter-letter copied.');
      window.prompt('Counter-letter — copy it and send it:', out);
    });
  }
  if (result.kind === 'refused') {
    add('Final 7-day notice (copies it)', () => {
      try {
        const fn = finalNotice(state.profile, b, law, r);
        copyText(`Subject: ${fn.subject}\n\n${fn.body}`, 'Final notice copied.');
        window.prompt('Final notice — copy it and send it:', `Subject: ${fn.subject}\n\n${fn.body}`);
      } catch (e) { alert(e.message); }
    });
  }
  if (result.kind === 'wants_id') {
    add('Mark ID refusal (noid)', () => { updateRequest(state, r.ref, { state: 'noid', id_wall: ID_WALL }); status('Marked as ID refusal.'); });
  }
  if (result.kind === 'no_record' || result.kind === 'done') {
    add('Mark request completed', () => { updateRequest(state, r.ref, { state: 'completed' }); status('Request marked completed.'); });
  }
  add('Copy classification', () => copyText(`${result.kind}\n${MEANING[result.kind] || ''}`, 'Copied.'));
});

// ---------- settings ----------
function renderSettings() {
  el('set-avoid-apps').checked = !!state.avoid_apps;
  const count = Object.keys(state.requests || {}).length;
  el('settings-info').textContent = `Saved in this browser (localStorage key fdb_web_state): 1 profile, ${count} request${count !== 1 ? 's' : ''}, ${JSON.stringify(state).length} bytes. Nothing leaves this device unless you send it.`;
}
el('btn-export').addEventListener('click', () => {
  const blob = new Blob([exportBackup(state)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'fdb_backup.json';
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
});
el('btn-import').addEventListener('click', () => el('import-file').click());
el('import-file').addEventListener('change', (ev) => {
  const file = ev.target.files && ev.target.files[0];
  if (!file) return;
  const fr = new FileReader();
  fr.onload = (e) => {
    try {
      const next = importBackup(state, e.target.result);
      Object.assign(state, next);
      selectedIds = Array.isArray(state.selection) ? state.selection.slice() : [];
      nav(); renderSettings(); renderSend();
      status('Backup imported.');
    } catch (err) { alert(err.message); }
  };
  fr.readAsText(file);
  ev.target.value = '';
});
el('btn-wipe').addEventListener('click', () => {
  if (!confirm('Wipe ALL local data (profile, requests, Gmail token)? This cannot be undone.')) return;
  wipeState();
  localStorage.removeItem(GMAIL_CID_KEY);
  localStorage.removeItem(GMAIL_TOKEN_KEY);
  location.reload();
});
el('set-avoid-apps').addEventListener('change', (e) => { state.avoid_apps = e.target.checked; saveState(state); });

// ---------- boot ----------
document.querySelectorAll('.tabs .tab').forEach(t => {
  t.addEventListener('click', (ev) => {
    ev.preventDefault();
    go(t.getAttribute('href').slice(1));
  });
});
renderCountries();
fillSetupForm();
nav();
if (isSetup(state)) {
  go('brokers').then(() => renderSend()).catch(() => {});
} else {
  el('tabs').hidden = true;
  showView('setup');
  status('');
}
renderSend();
renderSettings();
