// Client-side state, kept ONLY in localStorage. Nothing is sent anywhere except
// email the user chooses to send through their own Gmail account / mail client.

export const STORAGE_KEY = 'fdb_web_state';
export const VERSION = 1;

const EMPTY = () => ({
  version: VERSION,
  profile: null,
  brokers: {},
  requests: {},
  skip: [],
  selection: [],
  mail: [],
  avoid_apps: false,
  gmailClientId: '',
  gmailToken: null,
  createdAt: new Date().toISOString(),
});

function loadJSON(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (e) {
    return null;
  }
}

export function loadState() {
  const saved = loadJSON(STORAGE_KEY);
  if (!saved) return EMPTY();
  // Normalise: ensure every expected top-level key exists.
  const state = EMPTY();
  for (const key of Object.keys(state)) {
    if (saved[key] !== undefined) state[key] = saved[key];
  }
  return state;
}

export function saveState(state) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function getProfile(state) {
  return state.profile;
}

export function setProfile(state, profile) {
  state.profile = profile;
  saveState(state);
  return state;
}

export function wipeState() {
  localStorage.removeItem(STORAGE_KEY);
}

export function exportBackup(state) {
  return JSON.stringify(state, null, 2);
}

export function importBackup(state, jsonText) {
  let parsed;
  try { parsed = JSON.parse(jsonText); } catch (e) { throw new Error('Backup is not valid JSON.'); }
  if (!parsed || typeof parsed !== 'object' || !parsed.version) {
    throw new Error('Backup does not look like a f-ck_data_brokers state file.');
  }
  const next = EMPTY();
  for (const key of Object.keys(EMPTY())) {
    if (parsed[key] !== undefined) next[key] = parsed[key];
  }
  next.version = VERSION;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function newRef() {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return 'req-' + hex;
}

export function getRequest(state, ref) {
  return state.requests[ref] || null;
}

export function addRequest(state, request) {
  state.requests[request.ref] = request;
  saveState(state);
  return state;
}

export function updateRequest(state, ref, patch) {
  const request = state.requests[ref];
  if (!request) throw new Error('Unknown request reference: ' + ref);
  Object.assign(request, patch);
  saveState(state);
  return state;
}

export function setRequestState(state, ref, stateValue) {
  return updateRequest(state, ref, { state: stateValue });
}

export function allRequests(state) {
  return Object.values(state.requests || {});
}

export function unsentMail(state) {
  // First letters (draft, not form) then queued mail, mirroring the CLI's ordering.
  const items = [];
  for (const ref of Object.keys(state.requests || {})) {
    const r = state.requests[ref];
    if (r.state === 'draft' && !r.sent_at && !r.left_out) {
      items.push({ ref, label: 'request', subject: r.subject, body: r.body,
        broker: r.broker, name: r.brokerName, via: r.via || 'email' });
    }
  }
  for (const m of state.mail || []) {
    const r = state.requests[m.ref];
    if (r && !r.left_out) items.push({ ...m, broker: r.broker, name: r.brokerName, via: r.via || 'email' });
  }
  return items;
}

export function isSetup(state) {
  return !!(state.profile && state.profile.name && state.profile.email && state.profile.place);
}
