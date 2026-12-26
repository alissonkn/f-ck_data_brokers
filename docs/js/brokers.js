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

// Legal-form hints a name carries, used to decide whether two entries are one company.
const LEGAL_FORMS = {
  inc: 'us', incorporated: 'us', llc: 'us', corp: 'us', corporation: 'us', co: 'us', company: 'us',
  lp: 'us', llp: 'us', ltd: 'uk', limited: 'uk', plc: 'uk', gmbh: 'de', bv: 'nl',
};
const SHARED_DOMAINS = new Set(['gmail.com','outlook.com','hotmail.com','yahoo.com','onetrust.com']);

function domainsOf(entry) {
  const out = new Set();
  for (const value of [entry.email, entry.website, entry.rights_url]) {
    for (const part of String(value || '').split(/[;,\s]+/)) {
      if (!part) continue;
      let host = part.includes('@') ? part.split('@')[1] : part.replace(/^[a-z]+:\/\//, '').split('/')[0];
      const labels = host.split('.').filter(Boolean);
      let size = 2;
      if (labels.length >= 3 && labels[labels.length-1].length === 2 && ['co','com','org','net','ac','gov'].includes(labels[labels.length-2])) size = 3;
      if (labels.length >= size) out.add(labels.slice(-size).join('.'));
    }
  }
  return out;
}

function sameCompany(a, b) {
  const fa = new Set(Object.keys(LEGAL_FORMS).filter(w => a.name.toLowerCase().includes(w)));
  const fb = new Set(Object.keys(LEGAL_FORMS).filter(w => b.name.toLowerCase().includes(w)));
  const da = domainsOf(a), db = domainsOf(b);
  if (fa.size === 0 || fb.size === 0) return true;
  const shared = [...fa].some(x => fb.has(x));
  const domShared = [...da].some(x => db.has(x));
  return shared || domShared;
}

function isWeb(value) {
  if (!value) return false;
  const s = String(value);
  return s.startsWith('http://') || s.startsWith('https://');
}

function cleanEmail(value) {
  if (!value) return '';
  const s = String(value).trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : '';
}

function optoutMethods(broker) {
  const ways = [];
  if (cleanEmail(broker.email)) ways.push('email');
  if (isWeb(broker.rights_url) || isWeb(broker.website)) ways.push('form');
  return ways.length ? ways : ['form'];
}

function normalizeBroker(id, entry, type, listedOnly) {
  const only = entry.only ? [...entry.only] : (listedOnly ? [...listedOnly] : undefined);
  return {
    id, name: entry.name || '',
    email: cleanEmail(entry.email),
    website: entry.website || '',
    rights_url: entry.rights_url || '',
    source: entry.source || '',
    category: type || 'unsorted',
    optout_methods: optoutMethods(entry),
    only,
    business: entry.business === true,
    delete_url: entry.delete_url || '',
    export_url: entry.export_url || '',
    request_subject: entry.request_subject || '',
    checked: entry.checked || '',
  };
}

// Merge one broker into the map; a company listed twice keeps the first source.
function mergeOne(map, id, entry, type, listedOnly) {
  const key = id;
  if (map[key]) {
    // duplicate registration: keep first, note alias if domains/names say same company
    const existing = map[key];
    if (sameCompany(existing, entry)) return;
  }
  map[id] = normalizeBroker(id, entry, type, listedOnly);
}

export async function loadBrokers() {
  const [brokersResp, moreResp, typesResp] = await Promise.all([
    fetch(BROKERS_URL), fetch(MORE_URL), fetch(TYPES_URL),
  ]);
  if (!brokersResp.ok || !moreResp.ok || !typesResp.ok) {
    throw new Error('Could not load the broker registry data.');
  }
  const brokersJson = await brokersResp.json();
  const moreJson = await moreResp.json();
  const typesJson = await typesResp.json();
  const typesMap = typesJson.types || {};
  const listingMap = typesJson.listing || {};

  const map = {};
  const sourceOrder = ['ca','or','tx','more'];

  // Official registry entries (keyed object)
  for (const [id, entry] of Object.entries(brokersJson.brokers || {})) {
    const prefix = id.split('-')[0];
    const type = typesMap[id] || (id.startsWith('app-') ? 'platform' : (id.startsWith('tel-') ? 'phone-company' : 'unsorted'));
    mergeOne(map, id, entry, type, undefined);
  }

  // Reported / reviewed brokers (list)
  for (const entry of moreJson.brokers || []) {
    const nameKeyValue = nameKey(entry.name);
    const id = 'more-' + nameKeyValue;
    const type = typesMap[id] || 'unsorted';
    const only = entry.only && entry.only.length ? [...entry.only] : undefined;
    mergeOne(map, id, entry, type, only);
  }

  // Array form stable sort: registry sources first, then reported, then name.
  const order = {...sourceOrder.reduce((o,k,i)=>{o[k]=i;return o;}, {})};
  return Object.values(map).sort((a,b) => {
    const pa = order[a.id.split('-')[0]] !== undefined ? order[a.id.split('-')[0]] : 99;
    const pb = order[b.id.split('-')[0]] !== undefined ? order[b.id.split('-')[0]] : 99;
    if (pa !== pb) return pa - pb;
    if (a.source !== b.source) return a.source < b.source ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

// Filter a broker list by the UI controls.
export function filterBrokers(brokers, {query, type, place, method, includeBusiness, onlyRegistered, skipIds}) {
  const skip = new Set(skipIds || []);
  return brokers.filter(b => {
    if (skip.has(b.id)) return false;
    if (query) {
      const q = query.toLowerCase();
      if (!b.name.toLowerCase().includes(q) && !b.id.toLowerCase().includes(q) && !b.source.toLowerCase().includes(q)) return false;
    }
    if (type && b.category !== type) return false;
    if (place) {
      const only = b.only || [];
      if (!only.includes(place) && !only.includes('us_other') && !only.includes('eu')) return false;
    }
    if (method && !b.optout_methods.includes(method)) return false;
    if (!includeBusiness && b.business) return false;
    if (onlyRegistered && !b.id.startsWith('ca-') && !b.id.startsWith('or-') && !b.id.startsWith('tx-')) return false;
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
