// Broker data: loads the repository's brokers.json (the merged, canonical list
// built by the upstream update-list job — it already includes the reported
// more-* companies) and fills in any more_brokers.json entry not yet in it.
// Mirrors kinds.name_key so ids match the Python tool.

import { US_PLACES } from '../data/laws.js';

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

// Merge one broker into the map; a company listed twice keeps the first record
// (brokers.json is canonical, so raw more_brokers.json entries never overwrite it).
function mergeOne(map, id, entry, type, listedOnly) {
  if (map[id]) return;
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

// A derived "Europe" group for the location filter: EU/EEA-wide brokers plus
// the other European places the registry uses.
export const PLACE_GROUPS = {
  europe: ['eu', 'uk', 'switzerland', 'spain', 'austria'],
};
const US_SET = new Set(US_PLACES);
// EU member places whose residents are also covered by EU-wide ("eu") brokers.
const EU_MEMBERS = new Set(['spain', 'austria']);

// Strict location scoping for the Brokers view:
// - Europe: only brokers whose `only` list names a European place.
// - UK, Switzerland, Canada, Brazil, ...: only brokers whose `only` list names
//   that place (EU-member places also accept EU-wide brokers).
// - US state: brokers with no location restriction (US registries and global
//   companies) plus brokers that explicitly list that state.
// "All locations" (no place) shows every broker.
export function matchesPlace(broker, place) {
  if (!place) return true;
  const only = broker.only || [];
  if (place === 'europe') return only.some(p => PLACE_GROUPS.europe.includes(p));
  if (US_SET.has(place)) return only.length === 0 || only.includes(place);
  if (EU_MEMBERS.has(place)) return only.includes(place) || only.includes('eu');
  return only.includes(place);
}

// Filter a broker list by the UI controls.
export function filterBrokers(brokers, { query = '', type = '', place = '', method = '', includeBusiness = false, onlyRegistered = false, skipIds = [] } = {}) {
  const skip = new Set(skipIds || []);
  const q = String(query || '').toLowerCase();
  return brokers.filter(b => {
    if (skip.has(b.id)) return false;
    if (q && !b.name.toLowerCase().includes(q) && !b.id.toLowerCase().includes(q) && !b.source.toLowerCase().includes(q)) return false;
    if (type && b.category !== type) return false;
    if (place && !matchesPlace(b, place)) return false;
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
