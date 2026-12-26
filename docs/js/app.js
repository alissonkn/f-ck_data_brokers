// f-ck data brokers — static web app (client-side only).
import { PLACES } from './data/laws.js';
import { classify, MEANING } from './classify.js';
import { loadBrokers, filterBrokers, BROKER_TYPES, OPTOUT_METHODS } from './brokers.js';
import { loadState, saveState, setProfile, wipeState, exportBackup, importBackup,
  isSetup, getRequest, addRequest, updateRequest, setRequestState, allRequests,
  unsentMail, newRef } from './state.js';
import { firstLetter, reminderLetter, answerLetter, partialLetter, searchAgainLetter,
  finalNotice, formText, ID_WALL } from './letters.js';

const state = loadState();
let brokers = [];
let selectedIds = [];   // broker ids included in this batch

const el = id => document.getElementById(id);
const show = (id, view) => {
  document.querySelectorAll('.view').forEach(v => v.hidden = true);
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  const v = el(id); if (v) v.hidden = false;
  const t = el('tab-'+id); if (t) t.classList.add('active');
};
const nav = () => el('tabs').hidden = !isSetup(state);

function status(msg, kind){ const s = el('status'); if(s){ s.textContent = msg; s.className = 'status'+(kind||''); } }

// ---------- countries list (place keys -> display names) ----------
const PLACE_LABELS = {
  california:'California (US)', colorado:'Colorado (US)', connecticut:'Connecticut (US)',
  delaware:'Delaware (US)', indiana:'Indiana (US)', iowa:'Iowa (US)', kentucky:'Kentucky (US)',
  maryland:'Maryland (US)', minnesota:'Minnesota (US)', montana:'Montana (US)',
  nebraska:'Nebraska (US)', 'new_hampshire':'New Hampshire (US)', 'new_jersey':'New Jersey (US)',
  oregon:'Oregon (US)', 'rhode_island':'Rhode Island (US)', tennessee:'Tennessee (US)',
  texas:'Texas (US)', utah:'Utah (US)', virginia:'Virginia (US)', us_other:'Another US state',
  quebec:'Quebec (CA)', canada_other:'Canada (other)', eu:'EU / EEA', spain:'Spain',
  austria:'Austria', uk:'United Kingdom', brazil:'Brazil', australia:'Australia',
  'new_zealand':'New Zealand', switzerland:'Switzerland', mexico:'Mexico',
  'south_africa':'South Africa', japan:'Japan', chile:'Chile', argentina:'Argentina',
  colombia:'Colombia', ecuador:'Ecuador', peru:'Peru', uruguay:'Uruguay', israel:'Israel',
  india:'India', nepal:'Nepal', bhutan:'Bhutan', turkey:'Türkiye', 'south_korea':'South Korea',
  singapore:'Singapore', 'hong_kong':'Hong Kong', taiwan:'Taiwan', thailand:'Thailand',
  albania:'Albania','bosnia_herzegovina':'Bosnia and Herzegovina', kosovo:'Kosovo',
  montenegro:'Montenegro','north_macedonia':'North Macedonia', serbia:'Serbia',
  ukraine:'Ukraine', moldova:'Moldova','costa_rica':'Costa Rica','el_salvador':'El Salvador',
  nicaragua:'Nicaragua', panama:'Panama','dominican_republic':'Dominican Republic',
  jamaica:'Jamaica', barbados:'Barbados', bahamas:'The Bahamas', belize:'Belize',
  guatemala:'Guatemala', honduras:'Honduras','trinidad_tobago':'Trinidad and Tobago',
  guyana:'Guyana', suriname:'Suriname', paraguay:'Paraguay', philippines:'Philippines',
  china:'Mainland China', macao:'Macao', other:'Anywhere else',
};
const REGIONAL_PLACES = { china:'Mainland China', hong_kong:'Hong Kong', macao:'Macao', taiwan:'Taiwan' };

// ---------- setup ----------
function renderCountries(){
  const sel = el('setup-country');
  for (const [key, label] of Object.entries({...PLACE_LABELS, ...REGIONAL_PLACES})) {
    const o = document.createElement('option'); o.value = key; o.textContent = label; sel.appendChild(o);
  }
}
el('setup-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const fd = new FormData(ev.target);
  const profile = {
    name: fd.get('name'), email: fd.get('email'),
    email2: fd.get('email2') || undefined, city: fd.get('city') || undefined,
    region: fd.get('region') || undefined, country: fd.get('country'),
    place: fd.get('country'), reply_only: fd.get('reply_only') === 'on',
    alias_domain: fd.get('alias_domain') || undefined,
  };
  try { setProfile(state, profile); }
  catch (e) { alert(e.message); return; }
  status('Profile saved.');
  nav();
  show('brokers');
  await loadBrokerView();
});

// ---------- broker view ----------
function typeOption(t){ return `<option value="${t}">${t}</option>`; }
function placeOptions(){
  let out = '<option value="">All locations</option>';
  for (const [k,v] of Object.entries(PLACE_LABELS)) out += `<option value="${k}">${v}</option>`;
  return out;
}
async function loadBrokerView(){
  status('Loading broker registry…');
  if (brokers.length === 0) brokers = await loadBrokers();
  const typeSel = el('broker-type');
  typeSel.innerHTML = '<option value="">All types</option>' + Object.keys(BROKER_TYPES).map(typeOption).join('');
  el('broker-place').innerHTML = placeOptions();
  el('broker-method').innerHTML = '<option value="">All opt-out methods</option>' +
    Object.entries(OPTOUT_METHODS).map(([k,v])=>`<option value="${k}">${v}</option>`).join('');
  renderBrokerList();
}
function renderBrokerList(){
  const query = el('broker-search').value.toLowerCase();
  const type = el('broker-type').value;
  const place = el('broker-place').value;
  const method = el('broker-method').value;
  const business = el('broker-business').checked;
  const registered = el('broker-registered').checked;
  const filtered = filterBrokers(brokers, {query, type, place, method, includeBusiness: business, onlyRegistered: registered, skipIds: new Set(state.skip || [])});
  el('broker-count').textContent = `${filtered.length} broker${filtered.length!==1?'s':''}`;
  const grid = el('broker-list'); grid.innerHTML = '';
  const included = new Set(selectedIds);
  for (const b of filtered) {
    const card = document.createElement('div');
    card.className = 'broker-card';
    const methods = b.optout_methods.map(m => `<span class="tag">${m === 'email' ? '📧 email' : '📝 form'}</span>`).join('');
    const checked = included.has(b.id) ? 'checked' : '';
    card.innerHTML = `
      <label style="display:flex;align-items:flex-start;gap:8px">
        <input type="checkbox" value="${b.id}" ${checked} style="margin-top:2px">
        <div style="flex:1">
          <div class="name">${escapeHtml(b.name)}</div>
          <div class="src">${escapeHtml(b.source)}</div>
          <div>${methods}</div>
          ${b.business ? '<div style="color:#d97706;font-size:12px">Sells work contacts</div>' : ''}
        </div>
      </label>
    `;
    card.querySelector('input').addEventListener('change', (e) => {
      if (e.target.checked) selectedIds.push(b.id); else selectedIds = selectedIds.filter(x => x !== b.id);
    });
    grid.appendChild(card);
  }
}
el('broker-search').addEventListener('input', renderBrokerList);
el('broker-type').addEventListener('change', renderBrokerList);
el('broker-place').addEventListener('change', renderBrokerList);
el('broker-method').addEventListener('change', renderBrokerList);
el('broker-business').addEventListener('change', renderBrokerList);
el('broker-registered').addEventListener('change', renderBrokerList);

el('broker-next').addEventListener('click', () => {
  if (selectedIds.length === 0) { alert('Select at least one broker.'); return; }
  buildLetters();
  show('letters');
});

// ---------- letters ----------
function lawOf(b){
  const p = state.profile;
  if (!p) return 'policy';
  if (p.place && (p.place in {china:1,hong_kong:1,macao:1,taiwan:1})) return null; // regional body handled by letters.js
  return (PLACES[p.place] && PLACES[p.place][1]) || 'policy';
}
const PLACE_LAW = {}; // filled from PLACES below at runtime in buildLetters via letters.js requestText which uses LAW_NAME

function buildLetters(){
  const list = el('letter-list'); list.innerHTML = '';
  const includePlatforms = el('letter-platforms').checked;
  const toWrite = brokers.filter(b => selectedIds.includes(b.id) && (includePlatforms || !b.id.startsWith('app-')));
  el('letter-count').textContent = `${toWrite.length} letter${toWrite.length!==1?'s':''} ready`;
  const p = state.profile;
  for (const b of toWrite) {
    const ref = newRef();
    const law = lawOf(b);
    const everything = b.id.startsWith('app-') ? undefined : null; // platforms default to keep-account (APP_KEEP)
    let letter;
    try { letter = firstLetter(p, b, law, ref, everything); }
    catch (e) { continue; }
    const request = {
      ref, broker: b.id, brokerName: b.name, subject: letter.subject, body: letter.body,
      state: 'draft', via: b.optout_methods.includes('email') ? 'email' : 'form',
      created_at: new Date().toISOString(), sent_at: null, answers: [],
    };
    addRequest(state, request);
    const card = document.createElement('div'); card.className = 'letter';
    card.innerHTML = `
      <div class="ref">${ref} &mdash; ${escapeHtml(b.name)}</div>
      <div class="subject">${escapeHtml(letter.subject)}</div>
      <div class="actions">
        <button class="smallbtn" onclick="copyLetter('${ref}')">Copy body</button>
        <button class="smallbtn" onclick="editLetter('${ref}')">Edit</button>
        <button class="smallbtn" onclick="toggleSkipLetter('${ref}')">Skip</button>
      </div>
      <pre>${escapeHtml(letter.body)}</pre>
    `;
    list.appendChild(card);
  }
  el('letters-done').onclick = () => show('send');
}
window.copyLetter = (ref) => {
  const r = getRequest(state, ref); navigator.clipboard.writeText(r.body).then(() => alert('Copied.'));
};
window.editLetter = (ref) => {
  const r = getRequest(state, ref); const n = prompt('Edit body:', r.body);
  if (n !== null) { updateRequest(state, ref, { body: n }); buildLetters(); show('letters'); }
};
window.toggleSkipLetter = (ref) => {
  const r = getRequest(state, ref); updateRequest(state, ref, { left_out: !r.left_out });
  buildLetters(); show('letters');
};

// wire lawOf properly once PLACES loaded — handled by letters.js imports; PLACE_LAW unused.

// ---------- send ----------
function renderSend(){
  // Gmail
  const cid = localStorage.getItem('fdb_gmail_client_id') || '';
  el('gmail-client-id').value = cid;
  const authed = !!localStorage.getItem('fdb_gmail_token');
  el('gmail-oauth').hidden = !cid || !authed;
  el('gmail-send').hidden = !(cid && authed);
  el('gmail-inbox').hidden = !(cid && authed);
  el('gmail-auth-status').textContent = authed ? 'Authorized.' : 'Not authorized.';
  renderMailto();
  renderForms();
}
function renderMailto(){
  const list = el('mailto-list'); list.innerHTML = '';
  const items = unsentMail(state);
  const mails = items.filter(i => i.via === 'email' || i.label === 'request');
  for (const it of mails) {
    const r = getRequest(state, it.ref);
    const to = it.broker && brokers.find(b=>b.id===it.broker)?.email || '';
    const subject = encodeURIComponent(r.subject);
    const body = encodeURIComponent(r.body);
    const url = `mailto:${to}?subject=${subject}&body=${body}`;
    const card = document.createElement('div'); card.className = 'broker-card';
    card.innerHTML = `
      <div class="name">${escapeHtml(r.brokerName)}</div>
      <div style="font-size:12px;color:#666">${escapeHtml(r.subject)}</div>
      <div class="actions" style="margin-top:8px">
        <a href="${url}" class="btn smallbtn">Open mail client</a>
        <button class="smallbtn" onclick="copyTo('${it.ref}', 'to')">Copy recipient</button>
        <button class="smallbtn" onclick="copyTo('${it.ref}', 'subject')">Copy subject</button>
        <button class="smallbtn" onclick="copyTo('${it.ref}', 'body')">Copy body</button>
        <button class="smallbtn" onclick="markSent('${it.ref}')">Mark sent</button>
      </div>
    `;
    list.appendChild(card);
  }
}
window.copyTo = (ref, part) => {
  const r = getRequest(state, ref); const broker = brokers.find(b=>b.id===r.broker);
  let text = part === 'to' ? (broker.email||'') : (part === 'subject' ? r.subject : r.body);
  navigator.clipboard.writeText(text).then(() => alert('Copied.'));
};
window.markSent = (ref) => {
  setRequestState(state, ref, 'sent');
  status('Marked sent.');
  renderMailto();
};
function renderForms(){
  const list = el('forms-list'); list.innerHTML = '';
  const items = unsentMail(state);
  const forms = items.filter(i => i.via === 'form');
  for (const it of forms) {
    const r = getRequest(state, it.ref);
    const b = brokers.find(x=>x.id===r.broker);
    const card = document.createElement('div'); card.className = 'broker-card';
    card.innerHTML = `
      <div class="name">${escapeHtml(r.brokerName)}</div>
      <div style="font-size:12px;color:#666">${escapeHtml(b.rights_url || b.website || '')}</div>
      <div class="actions" style="margin-top:8px">
        ${b.rights_url ? `<a href="${b.rights_url}" target="_blank" rel=noopener class="btn smallbtn">Open form</a>` : ''}
        <button class="smallbtn" onclick="copyForm('${it.ref}')">Copy details</button>
        <button class="smallbtn" onclick="formStatus('${it.ref}','submitted')">Submitted</button>
        <button class="smallbtn" onclick="formStatus('${it.ref}','broken')">Form broken</button>
        <button class="smallbtn" onclick="formStatus('${it.ref}','noid')">Requires ID → refuse</button>
      </div>
    `;
    list.appendChild(card);
  }
}
window.copyForm = (ref) => {
  const r = getRequest(state, ref);
  navigator.clipboard.writeText(`Name: ${state.profile.name}\nEmail: ${state.profile.email}\n${state.profile.email2?'Other emails: '+state.profile.email2:''}\nLocation: ${[state.profile.city,state.profile.region,state.profile.country].filter(Boolean).join(', ')}\n\n---\n${r.body}`).then(()=>alert('Copied.'));
};
window.formStatus = (ref, status) => {
  if (status === 'submitted') setRequestState(state, ref, 'submitted');
  else if (status === 'broken') {
    const r = getRequest(state, ref);
    const ans = answerLetter(state.profile, brokers.find(x=>x.id===r.broker), lawOf(brokers.find(x=>x.id===r.broker)), r, 'form_broken');
    updateRequest(state, ref, { answer: ans, state: 'answered' });
  } else if (status === 'noid') {
    const r = getRequest(state, ref);
    updateRequest(state, ref, { state: 'noid', id_wall: ID_WALL });
  }
  renderForms(); status('Form status updated.');
}

// ---------- gmail oauth ----------
el('gmail-setup').addEventListener('click', () => {
  const cid = el('gmail-client-id').value.trim();
  if (!cid) { alert('Paste your Client ID first.'); return; }
  localStorage.setItem('fdb_gmail_client_id', cid);
  renderSend();
});
el('gmail-auth').addEventListener('click', () => {
  const cid = localStorage.getItem('fdb_gmail_client_id');
  const redirect = location.origin + '/oauth2callback.html';
  const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: cid, redirect_uri: redirect, response_type: 'token',
    scope: 'https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly',
    prompt: 'consent', access_type: 'offline',
  });
  const w = window.open(url, 'gmail-auth', 'width=600,height=700');
  const poll = setInterval(() => {
    try { if (w.closed) { clearInterval(poll); renderSend(); } } catch(e){}
  }, 1000);
});
window.handleGmailCallback = (token) => {
  localStorage.setItem('fdb_gmail_token', token);
  renderSend();
  status('Gmail authorized.');
};
el('gmail-send-queue').addEventListener('click', async () => {
  const delay = parseInt(el('gmail-delay').value || '3', 10);
  const items = unsentMail(state).filter(i => i.via === 'email');
  let done = 0;
  el('gmail-progress').textContent = `Sending ${items.length} email${items.length!==1?'s':''}…`;
  for (const it of items) {
    const r = getRequest(state, it.ref);
    const tok = localStorage.getItem('fdb_gmail_token');
    try {
      const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
        method: 'POST', headers: { Authorization: 'Bearer '+tok, 'Content-Type': 'application/json' },
        body: JSON.stringify({ raw: btoa('To: '+brokers.find(x=>x.id===r.broker).email+'\r\nSubject: '+r.subject+'\r\n\r\n'+r.body).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'') }),
      });
      if (!res.ok) throw new Error('HTTP '+res.status);
      setRequestState(state, it.ref, 'sent');
      done++;
      el('gmail-progress').textContent = `Sent ${done}/${items.length}`;
    } catch (e) {
      el('gmail-progress').textContent = `Failed on ${r.brokerName}: ${e.message}`;
      break;
    }
    if (delay > 0) await new Promise(res => setTimeout(res, delay * 1000));
  }
  renderMailto();
});
el('gmail-scan').addEventListener('click', async () => {
  const tok = localStorage.getItem('fdb_gmail_token');
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=20&q=from:(privacy OR dpo OR gdpr OR ccpa)', { headers: { Authorization: 'Bearer '+tok } });
  const data = await res.json();
  el('gmail-scan-result').textContent = `Found ${(data.messages||[]).length} recent messages. (Select one to classify below.)`;
});

// ---------- replies ----------
el('reply-classify').addEventListener('click', () => {
  const text = el('reply-text').value;
  const ref = el('reply-ref').value || detectRef(text) || '';
  const r = ref ? getRequest(state, ref) : null;
  const result = classify(text);
  const box = el('reply-result'); box.hidden = false;
  el('reply-heading').textContent = `Classification: ${result.kind}`;
  el('reply-meaning').textContent = MEANING[result.kind] || '';
  const actions = el('reply-actions'); actions.innerHTML = '';
  const add = (label, fn) => { const b = document.createElement('button'); b.className='btn'; b.textContent=label; b.onclick=fn; actions.appendChild(b); };
  if (r) {
    const b = brokers.find(x => x.id === r.broker);
    const law = lawOf(b);
    add('Generate counter-letter', () => {
      const ans = answerLetter(state.profile, b, law, r, result.kind);
      const out = `Subject: ${ans.subject}\n\n${ans.body}`;
      navigator.clipboard.writeText(out).then(() => alert('Counter-letter copied.'));
    });
    if (result.kind === 'refused') {
      add('Final 7-day notice', () => {
        try {
          const fn = finalNotice(state.profile, b, law, r);
          const out = `Subject: ${fn.subject}\n\n${fn.body}`;
          navigator.clipboard.writeText(out).then(() => alert('Final notice copied.'));
        } catch (e) { alert(e.message); }
      });
    }
    if (result.kind === 'wants_id') {
      add('ID refusal (noid)', () => {
        updateRequest(state, ref, { state: 'noid' });
        alert('Marked as ID-refusal (noid).');
      });
    }
  } else {
    add('Copy classification result', () => navigator.clipboard.writeText(`${result.kind}\n${MEANING[result.kind]||''}`).then(()=>alert('Copied.')));
  }
});
function detectRef(text){
  const m = text.match(/req-[0-9a-f]{8}/);
  return m ? m[0] : '';
}

// ---------- settings ----------
el('settings-info').textContent = `localStorage key: ${'fdb_web_state'}. ${JSON.stringify(state).length} bytes saved.`;
el('btn-export').addEventListener('click', () => {
  const blob = new Blob([exportBackup(state)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = 'fdb_backup.json'; a.click();
  URL.revokeObjectURL(url);
});
el('btn-import').addEventListener('click', () => el('import-file').click());
el('import-file').addEventListener('change', (ev) => {
  const file = ev.target.files[0]; if (!file) return;
  const fr = new FileReader(); fr.onload = (e) => {
    try { importBackup(state, e.target.result); status('Backup imported.'); nav(); renderSend(); el('settings-info').textContent = `localStorage key: fdb_web_state. ${JSON.stringify(state).length} bytes saved.`; }
    catch (err) { alert(err.message); }
  }; fr.readAsText(file);
});
el('btn-wipe').addEventListener('click', () => {
  if (!confirm('Wipe ALL local data (profile, requests, tokens)? Cannot be undone.')) return;
  wipeState(); localStorage.removeItem('fdb_gmail_client_id'); localStorage.removeItem('fdb_gmail_token');
  location.reload();
});
el('set-avoid-apps').addEventListener('change', (e) => {
  updateRequest && (state.avoid_apps = e.target.checked);
  saveState(state);
});

// ---------- boot ----------
renderCountries();
nav();
document.querySelectorAll('.tabs .tab').forEach(t => {
  t.addEventListener('click', (ev) => {
    ev.preventDefault();
    const target = t.getAttribute('href').replace('#', '');
    show(target);
    if (target === 'brokers') loadBrokerView();
    if (target === 'send') renderSend();
  });
});
if (isSetup(state)) { show('brokers'); loadBrokerView(); }
else { show('setup'); status(''); }
renderSend();
