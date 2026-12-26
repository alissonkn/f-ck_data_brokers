// Broker data: loads the repository's brokers.json + more_brokers.json and
// normalizes both into one broker list keyed by id. Mirrors the Python
// registry/read_more + kinds.name_key so the web app shows the same companies
// and types as the CLI tool.

export const BROKERS_URL = 'data/brokers.json';
export const MORE_URL = 'data/more_brokers.json';
export const TYPES_URL = 'data/broker_types.json';

// Boil a company name down the same way the Python tool does, so keys match.
export function nameKey(name) {
  let text = String(name || '').toLowerCase().replace(/\bd\/ ?b\/ ?a\b.*$/, '');
  text = text.replace(/[^a-z0-9 ]/g, ' ');
  text = text.replace(/\b(inc|incorporated|llc|corp|corporation|co|company|ltd|limited|lp|llp|plc|gmbh|bv|the)\b/g, ' ');
  return text.trim().replace(/\s+/g, '-');
}

// Port of addresses.web_address: a plain web address, or nothing.
export function webAddress(value) {
  let url = String(value || '').trim().replace(/[;,.]$/, '');
  if (url && !/^https?:\/\//i.test(url) && /^[A-Za-z0-9][A-Za-z0-9.-]*\.[A-Za-z]{2,}(?:[/?#][^\s"<>]*)?$/.test(url)) {
    url = 'https://' + url;
  }
  if (!/^https?:\/\/[^\s"<>]+$/i.test(url)) return '';
  return url.replace(/^https?:\/\//i, scheme => scheme.toLowerCase());
}

// Where the broker takes privacy requests (port of addresses.form_url): its
// registered privacy page, or failing that its website. Always https.
export function formUrl(broker) {
  const raw = webAddress(broker.rights_url) || webAddress(broker.website);
  return raw.replace(/^http:\/\//i, 'https://');
}

function cleanEmail(value) {
  if (!value) return '';
  const s = String(value).trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : '';
}

function optoutMethods(broker) {
  const ways = [];
  if (cleanEmail(broker.email)) ways.push('email');
  if (formUrl(broker)) ways.push('form');
  return ways.length ? ways : ['form'];
}

function normalizeBroker(id, entry, type, listedOnly) {
  const only = entry.only ? [...entry.only] : (listedOnly ? [...listedOnly] : undefined);
  const website = webAddress(entry.website);
  // Like the Python registry reader: a registered rights page that is not a
  // web address falls back to the company's website.
  const rightsUrl = webAddress(entry.rights_url) || website;
  return {
    id, name: entry.name || '',
    email: cleanEmail(entry.email),
    website,
    rights_url: rightsUrl,
    source: entry.source || '',
    category: type || 'unsorted',
    optout_methods: optoutMethods({ email: entry.email, rights_url: rightsUrl, website }),
    only,
    business: entry.business === true,
    delete_url: webAddress(entry.delete_url),
    export_url: webAddress(entry.export_url),
    request_subject: entry.request_subject || '',
    checked: entry.checked || '',
  };
}

// Legal-form hints a name carries, used to tell whether two entries are one company.
const LEGAL_FORMS = ['inc', 'incorporated', 'llc', 'corp', 'corporation', 'co', 'company', 'lp', 'llp', 'ltd', 'limited', 'plc', 'gmbh', 'bv'];
const SHARED_DOMAINS = new Set(['gmail.com', 'outlook.com', 'hotmail.com', 'yahoo.com', 'onetrust.com']);

function domainsOf(entry) {
  const out = new Set();
  for (const value of [entry.email, entry.website, entry.rights_url]) {
    for (const part of String(value || '').toLowerCase().split(/[;,\s]+/)) {
      if (!part) continue;
      const host = part.includes('@') ? part.split('@')[1] : part.replace(/^[a-z]+:\/\//, '').split('/')[0];
      const labels = host.split('.').filter(Boolean);
      let size = 2;
      if (labels.length >= 3 && labels[labels.length - 1].length === 2 && ['co', 'com', 'org', 'net', 'ac', 'gov'].includes(labels[labels.length - 2])) size = 3;
      if (labels.length >= size) out.add(labels.slice(-size).join('.'));
      if (out.size) break;
    }
  }
  return out;
}

function sameCompany(a, b) {
  const words = (name) => new Set(LEGAL_FORMS.filter(w => new RegExp('\\b' + w + '\\b').test(String(name).toLowerCase())));
  const fa = words(a.name), fb = words(b.name);
  const faCountry = { inc: 'us', incorporated: 'us', llc: 'us', corp: 'us', corporation: 'us', co: 'us', company: 'us', lp: 'us', llp: 'us', ltd: 'uk', limited: 'uk', plc: 'uk', gmbh: 'de', bv: 'nl' };
  const groupsA = new Set([...fa].map(w => faCountry[w]));
  const groupsB = new Set([...fb].map(w => faCountry[w]));
  if (!fa.size || !fb.size) return true;
  const sharedForm = [...groupsA].some(g => groupsB.has(g));
  const da = domainsOf(a), db = domainsOf(b);
  const sharedDomain = [...da].some(d => db.has(d) && !SHARED_DOMAINS.has(d));
  return sharedForm || sharedDomain;
}

// Merge one broker into the map; a duplicate registration of the same company is skipped.
function mergeOne(map, id, entry, type, listedOnly) {
  const existing = map[id];
  if (existing && sameCompany(existing, entry)) return;
  map[id] = normalizeBroker(id, entry, type, listedOnly);
}

const loader = (base, fetchImpl) => (name) => {
  const url = (base || '') + name;
  const f = fetchImpl || (typeof fetch === 'function' ? fetch : null);
  if (!f) throw new Error('No fetch available to load ' + url);
  return f(url).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status + ' loading ' + url); return r.json(); });
};

// Load and merge the registry. `options.loadJson(name)` may be injected by
// tests to avoid network access; `options.base` prefixes the default URLs.
export async function loadBrokers(options = {}) {
  const loadJson = options.loadJson || loader(options.base || '', options.fetchImpl);
  const [brokersJson, moreJson, typesJson] = await Promise.all([
    loadJson('data/brokers.json'), loadJson('data/more_brokers.json'), loadJson('data/broker_types.json'),
  ]);
  const typesMap = typesJson.types || {};
  const map = {};

  for (const [id, entry] of Object.entries(brokersJson.brokers || {})) {
    const type = typesMap[id] || (id.startsWith('app-') ? 'platform' : (id.startsWith('tel-') ? 'phone-company' : 'unsorted'));
    mergeOne(map, id, entry, type, undefined);
  }
  for (const entry of moreJson.brokers || []) {
    const id = 'more-' + nameKey(entry.name);
    const type = typesMap[id] || 'unsorted';
    const only = entry.only && entry.only.length ? [...entry.only] : undefined;
    mergeOne(map, id, entry, type, only);
  }

  const sourceOrder = { ca: 0, or: 1, tx: 2, more: 3 };
  const rank = (id) => (sourceOrder[id.split('-')[0]] !== undefined ? sourceOrder[id.split('-')[0]] : 99);
  return Object.values(map).sort((a, b) => rank(a.id) - rank(b.id) || a.source.localeCompare(b.source) || a.name.localeCompare(b.name));
}

// Filter a broker list by the UI controls.
export function filterBrokers(brokers, { query = '', type = '', place = '', method = '', includeBusiness = false, onlyRegistered = false, skipIds = [] } = {}) {
  const skip = new Set(skipIds || []);
  const q = String(query || '').toLowerCase();
  return brokers.filter(b => {
    if (skip.has(b.id)) return false;
    if (q && !b.name.toLowerCase().includes(q) && !b.id.toLowerCase().includes(q) && !b.source.toLowerCase().includes(q)) return false;
    if (type && b.category !== type) return false;
    if (place) {
      const only = b.only || [];
      if (only.length && !only.includes(place)) return false;
    }
    if (method && !b.optout_methods.includes(method)) return false;
    if (!includeBusiness && b.business) return false;
    if (onlyRegistered && !/^(ca|or|tx)-/.test(b.id)) return false;
    return true;
  });
}

export const BROKER_TYPES = {
  'people-search': 'Look people up by name, phone or address',
  'public-records': 'Publish court, arrest or property records',
  'marketing': 'Sell consumer lists, leads or audiences',
  'advertising': 'Online advertising and measurement',
  'location': 'Sell where phones and people go',
  'work-contacts': 'Sell contact details of people at work',
  'risk': 'Identity, fraud, credit, background and debt tracing',
  'health': 'Sell data about patients, health or care professionals',
  'platform': 'Social media, shops and big tech',
  'phone-company': 'Phone carriers',
  'other': 'Sell data in another way',
  'unsorted': 'Not yet sorted from company pages',
};
export const OPTOUT_METHODS = {
  email: 'A deletion/opt-out letter by email',
  form: 'The broker\'s own web form or privacy page',
};
