// f-ck data brokers — static web app (client-side only).
// Everything the user enters stays in this browser's localStorage. The only
// outbound requests are: loading the static broker data files, and (only after
// the user saves their own OAuth Client ID and signs in) the provider's OAuth
// and mail APIs (Google Gmail / Microsoft Graph).
import { PLACES } from '../data/laws.js';
import { classify, MEANING } from './classify.js';
import { loadBrokers, filterBrokers, BROKER_TYPES, OPTOUT_METHODS } from './brokers.js';
import { loadState, saveState, setProfile, wipeState, exportBackup, importBackup,
  isSetup, getRequest, addRequest, updateRequest, allRequests, unsentMail, newRef } from './state.js';
import { firstLetter, answerLetter, finalNotice, ID_WALL } from './letters.js';
import { PROVIDERS, PROVIDER_IDS, buildAuthUrl, authRedirectUrl, clientKey, tokenKey, defaultClientId,
  getAuth, activeToken, clearAuth, listenAuth, sendEmail, scanReplies, getReplyText } from './oauth.js';

const ANSWER_KINDS = new Set(['form_broken', 'form_details', 'use_form', 'wants_id', 'wants_details', 'refused']);
const LETTERS_PAGE = 50;

const state = loadState();
let brokers = [];
let brokersLoaded = false;
let selectedIds = Array.isArray(state.selection) ? state.selection.slice() : [];
let oauthProvider = PROVIDERS[state.oauthProvider] ? state.oauthProvider : 'google';
let lettersLimit = LETTERS_PAGE;
let placeInitialised = false;

const el = id => document.getElementById(id);
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brokerById = (id) => brokers.find(b => b.id === id) || null;
const lawOf = () => {
  const p = state.profile;
  return (p && PLACES[p.place] && PLACES[p.place][1]) || 'policy';
};
const todayIso = () => new Date().toISOString().slice(0, 10);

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
  if (isSetup(state)) el('tabs').hidden = false;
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
    const placeLabels = { europe: 'Europe (EU, UK, Switzerland…)' };
    el('broker-place').innerHTML = '<option value="">All locations</option>' +
      '<option value="europe">Europe (EU, UK, Switzerland…)</option>' +
      Object.keys(PLACES).map(k => `<option value="${escapeHtml(k)}">${escapeHtml(placeLabels[k] || PLACES[k][0])}</option>`).join('');
    el('broker-method').innerHTML = '<option value="">All opt-out methods</option>' + Object.entries(OPTOUT_METHODS).map(([k, v]) => `<option value="${k}">${escapeHtml(v)}</option>`).join('');
  }
  if (!placeInitialised) {
    placeInitialised = true;
    // Start with the brokers relevant to where the user lives (from Setup).
    const own = state.profile && state.profile.place;
    if (own && [...el('broker-place').options].some(o => o.value === own)) el('broker-place').value = own;
  }
  renderBrokerList();
}
function currentFiltered() {
  return filterBrokers(brokers, {
    query: el('broker-search').value, type: el('broker-type').value, place: el('broker-place').value,
    method: el('broker-method').value, includeBusiness: el('broker-business').checked,
    onlyRegistered: el('broker-registered').checked, skipIds: state.skip || [],
  });
}
function saveSelection() { state.selection = selectedIds.slice(); saveState(state); }
function renderBrokerList() {
  const filtered = currentFiltered();
  const place = el('broker-place').value;
  let scope = '';
  if (place) {
    const opt = [...el('broker-place').options].find(o => o.value === place);
    scope = ` · showing only brokers for ${opt ? opt.textContent : place}`;
  }
  el('broker-count').textContent = `${filtered.length} broker${filtered.length !== 1 ? 's' : ''} shown${scope}`;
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
      saveSelection();
      updateSelectionSummary(filtered.length);
    });
    frag.appendChild(card);
  }
  grid.appendChild(frag);
  updateSelectionSummary(filtered.length);
}
function updateSelectionSummary(shownCount) {
  const count = selectedIds.length;
  el('broker-selected-count').textContent = count ? `${count} selected` : 'Nothing selected yet';
  el('broker-next').textContent = count
    ? `Next: review letters for ${count} selected →`
    : `Generate letters for all ${shownCount} shown →`;
  el('broker-next-hint').textContent = count
    ? 'Only the selected brokers will get letters.'
    : 'Tip: use “Select all shown” first to include everyone in the current filter, or click here to use all brokers shown.';
}
function selectShown(emailOnly) {
  const list = currentFiltered().filter(b => !emailOnly || b.email);
  const set = new Set(selectedIds);
  for (const b of list) set.add(b.id);
  selectedIds = [...set];
  saveSelection();
  renderBrokerList();
  status(`${list.length} broker${list.length !== 1 ? 's' : ''} added — ${selectedIds.length} selected.`);
}
el('broker-select-all').addEventListener('click', () => selectShown(false));
el('broker-select-email').addEventListener('click', () => selectShown(true));
el('broker-clear-selection').addEventListener('click', () => {
  selectedIds = [];
  saveSelection();
  renderBrokerList();
});
['broker-search', 'broker-type', 'broker-place', 'broker-method', 'broker-business', 'broker-registered'].forEach(id => {
  el(id).addEventListener(id === 'broker-search' ? 'input' : 'change', renderBrokerList);
});
el('broker-next').addEventListener('click', () => {
  if (selectedIds.length === 0) {
    const list = currentFiltered();
    if (list.length === 0) { alert('No brokers match the current filters.'); return; }
    selectedIds = list.map(b => b.id);
    saveSelection();
  }
  generateLetters();
  showView('letters');
});

// ---------- letters (bodies are generated on demand) ----------
const draftRequests = () => allRequests(state).filter(r => r.state === 'draft' && !r.sent_at);

function everythingFor(r) {
  if (r.everything !== undefined) return r.everything;
  return r.broker.startsWith('app-') ? false : null;
}
// Compute subject/body for a draft. Edited or already-sent requests keep the
// stored text; generated drafts are computed from the current profile and the
// broker, mirroring the CLI's redraft-on-profile-change behaviour, so state
// stays small even with thousands of drafts.
function draftLetter(r) {
  if (r.subject && r.body) return { subject: r.subject, body: r.body };
  const b = brokerById(r.broker);
  if (!b) return { subject: r.subject || r.brokerName || '', body: r.body || '' };
  let base;
  try { base = firstLetter(state.profile, b, lawOf(), r.ref, everythingFor(r)); }
  catch (e) { base = { subject: r.subject || '', body: r.body || '' }; }
  return { subject: r.subject || base.subject, body: r.body || base.body };
}
// Freeze subject/body into the record (before sending, answering or editing).
function snapshotRequest(r) {
  const l = draftLetter(r);
  if (!r.subject) r.subject = l.subject;
  if (!r.body) r.body = l.body;
  return r;
}

// Create drafts for the selected brokers without duplicating existing drafts.
function generateLetters() {
  const includePlatforms = el('letter-platforms').checked;
  const toWrite = brokers.filter(b => selectedIds.includes(b.id) && (includePlatforms || !b.id.startsWith('app-')));
  for (const r of draftRequests()) {
    if (!toWrite.some(b => b.id === r.broker)) delete state.requests[r.ref];
  }
  const have = new Set(draftRequests().map(r => r.broker));
  const created = new Date().toISOString();
  for (const b of toWrite) {
    if (have.has(b.id)) continue;
    const ref = newRef();
    state.requests[ref] = {
      ref, broker: b.id, brokerName: b.name, state: 'draft',
      via: b.email ? 'email' : 'form',
      everything: b.id.startsWith('app-') ? false : null, // platforms keep the account by default
      created_at: created, sent_at: null, answers: [],
    };
  }
  try { saveState(state); }
  catch (e) { alert('The browser could not save this many requests (' + e.message + '). Try selecting a smaller group.'); return; }
  lettersLimit = LETTERS_PAGE;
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
    list.innerHTML = '<p class="muted">No draft letters yet. Pick brokers in the Brokers tab (or click “Generate letters for all shown”), then come back here.</p>';
    return;
  }
  for (const r of drafts.slice(0, lettersLimit)) {
    const letter = draftLetter(r);
    const card = document.createElement('div');
    card.className = 'letter';
    card.dataset.ref = r.ref;
    card.innerHTML = `
      <div class="ref">${escapeHtml(r.ref)} &mdash; ${escapeHtml(r.brokerName)} &middot; ${r.via === 'form' ? 'web form' : 'email'}${r.left_out ? ' &middot; <b>skipped</b>' : ''}</div>
      <div class="subject">${escapeHtml(letter.subject)}</div>
      <div class="letter-actions">
        <button class="btn smallbtn" data-act="copy">Copy body</button>
        <button class="btn smallbtn" data-act="edit">Edit</button>
        <button class="btn smallbtn" data-act="skip">${r.left_out ? 'Restore' : 'Skip'}</button>
      </div>
      <pre>${escapeHtml(letter.body)}</pre>`;
    card.querySelector('[data-act="copy"]').addEventListener('click', () => copyText(draftLetter(r).body, 'Letter copied.'));
    card.querySelector('[data-act="edit"]').addEventListener('click', () => {
      const cur = draftLetter(r);
      const next = prompt('Edit letter body:', cur.body);
      if (next !== null) { updateRequest(state, r.ref, { subject: cur.subject, body: next }); renderLetters(); }
    });
    card.querySelector('[data-act="skip"]').addEventListener('click', () => {
      updateRequest(state, r.ref, { left_out: !r.left_out });
      renderLetters();
    });
    list.appendChild(card);
  }
  if (drafts.length > lettersLimit) {
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'btn';
    more.id = 'letters-show-more';
    more.textContent = `Show more letters (${drafts.length - lettersLimit} remaining)`;
    more.addEventListener('click', () => { lettersLimit += 100; renderLetters(); });
    list.appendChild(more);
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

function markRequestSent(r) {
  snapshotRequest(r);
  r.state = 'sent';
  r.sent_at = todayIso();
  saveState(state);
}

// ---------- send view ----------
// A visitor's own saved Client ID wins; otherwise the site's built-in one
// (docs/js/oauth-config.js) is used, which gives one-click sign-in.
function effectiveClientId(providerId) {
  return localStorage.getItem(clientKey(providerId)) || defaultClientId(providerId) || '';
}

function renderSend() {
  const sel = el('oauth-provider');
  if (sel.options.length === 0) {
    sel.innerHTML = PROVIDER_IDS.map(id => `<option value="${id}">${escapeHtml(PROVIDERS[id].label)}</option>`).join('');
  }
  sel.value = oauthProvider;
  const cfg = PROVIDERS[oauthProvider];
  const ownCid = localStorage.getItem(clientKey(cfg.id)) || '';
  const siteCid = defaultClientId(cfg.id);
  const cid = ownCid || siteCid;
  const usingSite = !ownCid && !!siteCid;
  el('oauth-client-id').value = ownCid;
  el('oauth-client-id').placeholder = cfg.placeholder;
  el('oauth-client-label').childNodes[0].nodeValue = cfg.label + ' OAuth Client ID ';
  const auth = getAuth(cfg.id);
  const active = activeToken(cfg.id);
  const signInLabel = `Sign in with ${cfg.id === 'microsoft' ? 'Microsoft' : 'Google'}`;
  el('oauth-signin').textContent = signInLabel;
  el('oauth-signin').hidden = !cid || !!active;
  el('oauth-disconnect').hidden = !auth;
  el('oauth-tools').hidden = !active;
  // The Client ID / setup section is expanded only when the visitor must
  // supply their own. With a built-in site Client ID the page is one-click.
  el('oauth-advanced').open = !cid;
  el('oauth-advanced-summary').textContent = usingSite ? 'Use your own OAuth Client ID instead' : 'Use your own OAuth Client ID';
  el('oauth-advanced-note').textContent = usingSite
    ? 'This site has a built-in sign-in — just click the sign-in button above. Developers can still paste their own Client ID here to override it.'
    : (ownCid
      ? 'Your own Client ID is saved in this browser. It takes priority over any built-in one.'
      : 'This site has no built-in Client ID yet, so paste your own OAuth Client ID from the provider\'s console (see the setup steps below). Site owners can enable one-click sign-in for everyone by setting it once in docs/js/oauth-config.js.');
  if (active) {
    const when = new Date(active.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const mins = Math.max(1, Math.round((active.expiresAt - Date.now()) / 60000));
    el('oauth-status').textContent = `Connected to ${cfg.label}. Session valid until ${when} (~${mins} min).`;
  } else if (auth && auth.expired) {
    el('oauth-status').textContent = `Your ${cfg.label} session expired. Click “${signInLabel}” to reconnect.`;
  } else if (cid) {
    el('oauth-status').textContent = usingSite
      ? `Ready — click “${signInLabel}” to connect your ${cfg.label} account.`
      : `Client ID saved. Click “${signInLabel}” — sign-in opens in a new tab and hands the token back here.`;
  } else {
    el('oauth-status').textContent = `Paste your OAuth Client ID below, then click “${signInLabel}”.`;
  }
  const redirect = authRedirectUrl();
  el('oauth-redirect-hint').textContent = redirect;
  el('oauth-steps').innerHTML = cfg.steps.map(s => `<li>${escapeHtml(s)}</li>`).join('') +
    `<li>Provider console: <a href="${escapeHtml(cfg.helpUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(cfg.helpUrl)}</a></li>`;
  el('oauth-signin-link').href = cid ? buildAuthUrl(cfg.id, cid, redirect) : '#';
  el('oauth-blocked').hidden = true;
  renderMailto();
  renderForms();
}

function renderMailto() {
  const list = el('mailto-list');
  list.innerHTML = '';
  const items = unsentMail(state).filter(i => i.via === 'email');
  if (items.length === 0) { list.innerHTML = '<p class="muted">No emails waiting to be sent.</p>'; return; }
  for (const it of items) {
    const r = getRequest(state, it.ref);
    const b = brokerById(r.broker);
    const to = (b && b.email) || '';
    const letter = draftLetter(r);
    const href = `mailto:${to}?subject=${encodeURIComponent(letter.subject)}&body=${encodeURIComponent(letter.body)}`;
    const card = document.createElement('div');
    card.className = 'broker-card';
    card.dataset.ref = r.ref;
    card.innerHTML = `
      <div class="name">${escapeHtml(r.brokerName)}</div>
      <div class="src">To: ${escapeHtml(to || '(no email on file)')}</div>
      <div class="src">${escapeHtml(letter.subject)}</div>
      <div class="actions" style="margin-top:8px">
        ${to ? `<a class="btn smallbtn" href="${escapeHtml(href)}">Open mail client</a>` : ''}
        <button class="btn smallbtn" data-act="to">Copy recipient</button>
        <button class="btn smallbtn" data-act="subject">Copy subject</button>
        <button class="btn smallbtn" data-act="body">Copy body</button>
        <button class="btn smallbtn" data-act="sent">Mark sent</button>
      </div>`;
    card.querySelector('[data-act="to"]').addEventListener('click', () => copyText(to, 'Recipient copied.'));
    card.querySelector('[data-act="subject"]').addEventListener('click', () => copyText(draftLetter(r).subject, 'Subject copied.'));
    card.querySelector('[data-act="body"]').addEventListener('click', () => copyText(draftLetter(r).body, 'Body copied.'));
    card.querySelector('[data-act="sent"]').addEventListener('click', () => {
      markRequestSent(r);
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
    card.dataset.ref = r.ref;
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
      const text = `Name: ${p.name}\nEmail: ${p.email}\n${p.email2 ? 'Other emails: ' + p.email2 + '\n' : ''}Location: ${[p.city, p.region, p.country].filter(Boolean).join(', ')}\n\n---\n${draftLetter(r).body}`;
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
    snapshotRequest(r);
    r.state = 'submitted'; r.sent_at = todayIso();
    saveState(state);
  } else if (action === 'broken') {
    snapshotRequest(r);
    const b = brokerById(r.broker) || { name: r.brokerName, category: '', regional: false };
    r.answer = answerLetter(state.profile, b, lawOf(), r, 'form_broken');
    r.state = 'answered';
    saveState(state);
  } else if (action === 'noid') {
    snapshotRequest(r);
    r.state = 'noid'; r.id_wall = ID_WALL;
    saveState(state);
  }
  renderForms();
  status('Form status updated.');
}

// ---------- OAuth 2.0: new tab + token handed back (Google / Microsoft) ----------
el('oauth-provider').addEventListener('change', (e) => {
  oauthProvider = PROVIDERS[e.target.value] ? e.target.value : 'google';
  state.oauthProvider = oauthProvider;
  saveState(state);
  renderSend();
});
el('oauth-save').addEventListener('click', () => {
  const cfg = PROVIDERS[oauthProvider];
  const cid = el('oauth-client-id').value.trim();
  if (!cid) { alert('Paste your OAuth Client ID first.'); return; }
  localStorage.setItem(clientKey(cfg.id), cid);
  renderSend();
  status(cfg.label + ' Client ID saved in this browser.');
});
el('oauth-signin').addEventListener('click', () => {
  const cfg = PROVIDERS[oauthProvider];
  const cid = effectiveClientId(cfg.id);
  if (!cid) {
    el('oauth-advanced').open = true;
    status('Paste your OAuth Client ID under “Use your own OAuth Client ID” first.', true);
    return;
  }
  const url = buildAuthUrl(cfg.id, cid, authRedirectUrl());
  const w = window.open(url, '_blank');
  if (!w) {
    el('oauth-signin-link').href = url;
    el('oauth-blocked').hidden = false;
  } else {
    status('Sign-in opened in a new tab. It will hand the token back to this tab automatically.');
  }
});
el('oauth-disconnect').addEventListener('click', () => {
  clearAuth(oauthProvider);
  renderSend();
  status('Disconnected.');
});
el('oauth-copy-redirect').addEventListener('click', () => copyText(authRedirectUrl(), 'Redirect URI copied.'));

// Called directly by the callback page if it still has an opener reference.
window.handleOAuthCallback = () => { renderSend(); status('Connected.'); };
// Primary path: the callback tab stores the token; this tab hears about it.
listenAuth((providerId) => {
  if (providerId === oauthProvider) renderSend();
  status(`Connected to ${PROVIDERS[providerId].label}.`);
});

el('oauth-send-queue').addEventListener('click', async () => {
  const cfg = PROVIDERS[oauthProvider];
  const token = activeToken(cfg.id);
  if (!token) { alert('Sign in to ' + cfg.label + ' first.'); return; }
  const delay = Math.max(0, parseInt(el('send-delay').value || '3', 10) || 0);
  const items = unsentMail(state).filter(i => i.via === 'email');
  const progress = el('oauth-send-progress');
  if (items.length === 0) { progress.textContent = 'Nothing queued.'; return; }
  el('oauth-send-queue').disabled = true;
  let done = 0;
  try {
    for (const it of items) {
      const r = getRequest(state, it.ref);
      const b = brokerById(r.broker);
      const to = (b && b.email) || '';
      if (!to) { progress.textContent = `Skipped ${r.brokerName}: no email on file.`; continue; }
      const letter = draftLetter(r);
      progress.textContent = `Sending ${done + 1}/${items.length}: ${r.brokerName}…`;
      try {
        await sendEmail(cfg.id, token.accessToken, { to, subject: letter.subject, body: letter.body });
        r.subject = letter.subject; r.body = letter.body;
        r.state = 'sent'; r.sent_at = todayIso();
        saveState(state);
        done++;
        progress.textContent = `Sent ${done}/${items.length}.`;
      } catch (e) {
        if (/HTTP 401/.test(e.message)) progress.textContent = `Session expired at ${r.brokerName}. Click “${el('oauth-signin').textContent}” to reconnect, then send again.`;
        else progress.textContent = `Stopped at ${r.brokerName}: ${e.message}`;
        break;
      }
      if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay * 1000));
    }
  } finally {
    el('oauth-send-queue').disabled = false;
    renderMailto();
  }
});

el('oauth-scan').addEventListener('click', async () => {
  const cfg = PROVIDERS[oauthProvider];
  const token = activeToken(cfg.id);
  if (!token) { alert('Sign in to ' + cfg.label + ' first.'); return; }
  const box = el('oauth-scan-result');
  box.textContent = 'Scanning for broker replies…';
  try {
    const msgs = await scanReplies(cfg.id, token.accessToken, 15);
    box.innerHTML = '';
    if (msgs.length === 0) { box.textContent = 'No broker replies found.'; return; }
    const note = document.createElement('p');
    note.className = 'muted';
    note.textContent = `${msgs.length} matching message${msgs.length !== 1 ? 's' : ''}. Choose one to classify below.`;
    box.appendChild(note);
    for (const m of msgs) {
      const row = document.createElement('div');
      row.className = 'broker-card';
      row.dataset.id = m.id;
      row.innerHTML = `
        <div class="name">${escapeHtml(m.from || '(unknown sender)')}</div>
        <div class="src">${escapeHtml(m.subject || '')} &middot; ${escapeHtml(m.date || '')}</div>
        <div class="actions" style="margin-top:8px"><button class="btn smallbtn">Open &amp; classify</button></div>`;
      row.querySelector('button').addEventListener('click', async () => {
        try {
          const text = (await getReplyText(cfg.id, token.accessToken, m.id)) || m.subject || '';
          el('reply-text').value = text;
          el('reply-ref').value = detectRef(text);
          showView('reply');
          el('reply-classify').click();
        } catch (e) { alert('Could not open the message: ' + e.message); }
      });
      box.appendChild(row);
    }
  } catch (e) {
    if (/HTTP 401/.test(e.message)) box.textContent = `Session expired. Click “${el('oauth-signin').textContent}” to reconnect, then scan again.`;
    else box.textContent = 'Scan failed: ' + e.message;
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
  if (text.trim().length === 0) { el('reply-meaning').textContent = 'Paste the reply text first.'; return; }
  if (!r) {
    if (ref) add('Copy note', () => copyText(`No local request matches ${ref}.`, 'Copied.'));
    add('Copy classification', () => copyText(`${result.kind}\n${MEANING[result.kind] || ''}`, 'Copied.'));
    return;
  }
  snapshotRequest(r);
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
        const out = `Subject: ${fn.subject}\n\n${fn.body}`;
        copyText(out, 'Final notice copied.');
        window.prompt('Final notice — copy it and send it:', out);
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
      oauthProvider = PROVIDERS[state.oauthProvider] ? state.oauthProvider : 'google';
      nav(); renderSettings(); renderSend();
      status('Backup imported.');
    } catch (err) { alert(err.message); }
  };
  fr.readAsText(file);
  ev.target.value = '';
});
el('btn-wipe').addEventListener('click', () => {
  if (!confirm('Wipe ALL local data (profile, requests, OAuth tokens and Client IDs)? This cannot be undone.')) return;
  wipeState();
  for (const id of PROVIDER_IDS) { localStorage.removeItem(clientKey(id)); localStorage.removeItem(tokenKey(id)); }
  localStorage.removeItem('fdb_gmail_client_id');
  localStorage.removeItem('fdb_gmail_token');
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
