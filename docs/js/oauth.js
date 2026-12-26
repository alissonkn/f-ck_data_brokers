// Browser-only OAuth 2.0 (implicit flow) helpers for static hosting.
//
// Flow: the app opens the provider's sign-in page in a NEW TAB. After consent
// the provider redirects that tab to oauth2callback.html (same origin), which
// stores the token in localStorage and broadcasts it. The app tab picks the
// token up from the `storage` event, a BroadcastChannel message, or when it
// regains focus — no popup handle, no opener, no backend.
//
// Providers: Google (Gmail API) and Microsoft (Outlook / Graph API).

export const AUTH_CHANNEL = 'fdb-auth';
export const TOKEN_PREFIX = 'fdb_auth_';
export const CLIENT_PREFIX = 'fdb_client_id_';

import { DEFAULT_CLIENT_IDS } from './oauth-config.js';

// The site's built-in Client ID for a provider ('' when the site owner has not
// configured one). The app prefers a visitor's own saved Client ID over this.
export function defaultClientId(providerId) {
  const ids = (typeof globalThis !== 'undefined' && globalThis.__FDB_DEFAULT_CLIENT_IDS__) || DEFAULT_CLIENT_IDS;
  return (ids && ids[providerId]) || '';
}

export const PROVIDERS = {
  google: {
    id: 'google',
    label: 'Google (Gmail)',
    placeholder: '1234567890-abc.apps.googleusercontent.com',
    authEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
    scopes: ['https://www.googleapis.com/auth/gmail.send', 'https://www.googleapis.com/auth/gmail.readonly'],
    extraParams: { response_type: 'token', prompt: 'consent', include_granted_scopes: 'true' },
    helpUrl: 'https://console.cloud.google.com/apis/credentials',
    steps: [
      'Open console.cloud.google.com signed in with any Google account — a free personal Gmail address works; no Google Workspace or billing is needed.',
      'Create a new project (any name), select it, then open APIs & Services → Library and enable the Gmail API.',
      'OAuth consent screen: choose External, add your own Gmail address as a test user, and keep the app in Testing (fine for personal use; if Google ends the session after 7 days, just sign in again).',
      'Add the scopes gmail.send and gmail.readonly (under Data access).',
      'Credentials → Create credentials → OAuth client ID → Web application. Add the Authorized redirect URI shown below, then Create.',
      'Copy the Client ID (ends in .apps.googleusercontent.com; no client secret is needed), paste it above and click “Save client ID”.',
      'Click “Sign in with Google in a new tab”, pick your account and approve. If Google warns the app is unverified, choose Advanced → Go to … — it is your own Client ID — then allow gmail.send and gmail.readonly.',
      'Use the same Google account as a test user and as the mailbox you send from. You can repeat these steps for other accounts with separate Client IDs.',
    ],
  },
  microsoft: {
    id: 'microsoft',
    label: 'Microsoft (Outlook / Hotmail)',
    placeholder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx',
    authEndpoint: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    scopes: ['User.Read', 'Mail.Send', 'Mail.Read'],
    extraParams: { response_type: 'token', response_mode: 'fragment' },
    helpUrl: 'https://portal.azure.com/#view/Microsoft_AAD_RegistrationsMenuBlade~1',
    steps: [
      'Open portal.azure.com (Microsoft Entra ID) or entra.microsoft.com signed in with any Microsoft account — a free personal Outlook/Hotmail account works; registering an app needs no paid subscription.',
      'App registrations → New registration. Supported account types: “Accounts in any organizational directory and personal Microsoft accounts”. Add a Single-page application (SPA) redirect URI equal to the URI shown below, then Register.',
      'Authentication: confirm Access tokens (implicit) is enabled for the SPA platform and the redirect URI matches exactly.',
      'API permissions → Add a permission → Microsoft Graph → Delegated permissions → add Mail.Send, Mail.Read and User.Read (grant admin consent if your tenant requires it).',
      'Overview → copy the Application (client) ID (a GUID; no client secret is needed), paste it above and click “Save client ID”.',
      'Click “Sign in with Microsoft in a new tab”, choose your Outlook/Hotmail account and approve — the token is handed back to this tab automatically.',
    ],
  },
};
export const PROVIDER_IDS = Object.keys(PROVIDERS);

export function clientKey(providerId) { return CLIENT_PREFIX + providerId; }
export function tokenKey(providerId) { return TOKEN_PREFIX + providerId; }

export function authRedirectUrl(href) {
  // Relative to the current page, so GitHub Pages project sites (/repo/) work.
  const base = href || (typeof location !== 'undefined' ? location.href : 'https://example.invalid/');
  return new URL('oauth2callback.html', base).href;
}

export function buildAuthUrl(providerId, clientId, redirectUri) {
  const p = PROVIDERS[providerId];
  if (!p) throw new Error('Unknown provider: ' + providerId);
  if (!clientId) throw new Error('Missing Client ID for ' + p.label);
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: p.scopes.join(' '),
    state: providerId,
    ...p.extraParams,
  });
  return p.authEndpoint + '?' + params.toString();
}

export function saveAuth(providerId, accessToken, expiresInSeconds) {
  if (!PROVIDERS[providerId]) throw new Error('Unknown provider: ' + providerId);
  const now = Date.now();
  const seconds = parseInt(expiresInSeconds, 10);
  const record = {
    provider: providerId,
    accessToken,
    obtainedAt: now,
    expiresAt: now + (Number.isFinite(seconds) && seconds > 0 ? seconds : 3600) * 1000,
  };
  localStorage.setItem(tokenKey(providerId), JSON.stringify(record));
  return record;
}

// Returns the stored auth record (possibly expired: check .expired) or null.
export function getAuth(providerId) {
  if (!PROVIDERS[providerId]) return null;
  let record;
  try { record = JSON.parse(localStorage.getItem(tokenKey(providerId)) || 'null'); } catch (e) { return null; }
  if (!record || !record.accessToken) return null;
  return { ...record, expired: !!(record.expiresAt && Date.now() >= record.expiresAt) };
}

export function clearAuth(providerId) {
  localStorage.removeItem(tokenKey(providerId));
}

// Valid (non-expired) token for a provider, or null.
export function activeToken(providerId) {
  const record = getAuth(providerId);
  return record && !record.expired ? record : null;
}

// Ask other open tabs (and the callback tab) for their current auth state.
export function requestAuthState() {
  if (typeof BroadcastChannel === 'undefined') return;
  try { new BroadcastChannel(AUTH_CHANNEL).postMessage({ type: 'auth-state-request' }); } catch (e) { /* ignore */ }
}

// Call `onChange(providerId)` in this tab whenever a token is stored by the
// callback tab: via the storage event, BroadcastChannel, or window focus.
export function listenAuth(onChange) {
  if (typeof window === 'undefined') return () => {};
  const notify = (providerId) => { if (providerId && PROVIDERS[providerId]) onChange(providerId); };
  const onStorage = (ev) => {
    if (!ev.key || !ev.key.startsWith(TOKEN_PREFIX) || !ev.newValue) return;
    notify(ev.key.slice(TOKEN_PREFIX.length));
  };
  window.addEventListener('storage', onStorage);
  let channel = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel(AUTH_CHANNEL);
      channel.onmessage = (ev) => {
        const msg = ev.data || {};
        if (msg.type === 'auth') {
          const p = PROVIDERS[msg.provider];
          if (!p) return;
          if (msg.clientId && msg.clientKey) localStorage.setItem(msg.clientKey, String(msg.clientId));
          saveAuth(msg.provider, msg.accessToken, msg.expiresIn);
          notify(msg.provider);
        } else if (msg.type === 'auth-state-request') {
          for (const id of PROVIDER_IDS) {
            const record = getAuth(id);
            if (record && !record.expired) channel.postMessage({ type: 'auth', provider: id, accessToken: record.accessToken, expiresIn: Math.max(1, Math.round((record.expiresAt - Date.now()) / 1000)) });
          }
        }
      };
    } catch (e) { channel = null; }
  }
  const onFocus = () => {
    for (const id of PROVIDER_IDS) {
      const record = getAuth(id);
      if (record && !record.expired && record.obtainedAt > (lastSeen[id] || 0)) notify(id);
      if (record) lastSeen[id] = Math.max(lastSeen[id] || 0, record.obtainedAt);
    }
  };
  const lastSeen = {};
  for (const id of PROVIDER_IDS) { const r = getAuth(id); if (r) lastSeen[id] = r.obtainedAt; }
  window.addEventListener('focus', onFocus);
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (!document.hidden) onFocus(); });
  // Fallback for browsers where neither event fired while the tab was hidden.
  const win = typeof window !== 'undefined' ? window : globalThis;
  const timer = win.setInterval ? win.setInterval(onFocus, 5000) : null;
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener('focus', onFocus);
    if (channel) channel.close();
    if (timer) win.clearInterval(timer);
  };
}

// ---- API calls -------------------------------------------------------------------

function base64Bytes(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}
function base64Url(bytes) {
  return base64Bytes(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function decodeBase64Url(text) {
  const bin = atob(String(text || '').replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
}

export function buildRawEmail(to, subject, body) {
  const ascii = /^[\x20-\x7E]*$/.test(subject);
  const subjectHeader = ascii ? subject : '=?UTF-8?B?' + base64Bytes(new TextEncoder().encode(subject)) + '?=';
  return ['To: ' + to, 'Subject: ' + subjectHeader, 'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: 8bit', '', body].join('\r\n');
}

function stripHtml(html) {
  return String(html || '').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n').trim();
}

function gmailText(payload) {
  if (!payload) return '';
  if (payload.mimeType === 'text/plain' && payload.body && payload.body.data) return decodeBase64Url(payload.body.data);
  for (const part of payload.parts || []) { const text = gmailText(part); if (text) return text; }
  if (payload.body && payload.body.data) return decodeBase64Url(payload.body.data);
  return '';
}

const SEARCH_QUERY = 'privacy OR deletion OR optout OR "opt-out" OR gdpr OR ccpa OR dsar OR removal OR "data request"';

// Send one plain-text email through the provider.
export async function sendEmail(providerId, token, { to, subject, body }) {
  if (!to) throw new Error('No recipient email address');
  if (providerId === 'google') {
    const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw: base64Url(new TextEncoder().encode(buildRawEmail(to, subject, body))) }),
    });
    if (!res.ok) throw new Error('Gmail API HTTP ' + res.status);
    return (await res.json()).id || 'sent';
  }
  if (providerId === 'microsoft') {
    const res = await fetch('https://graph.microsoft.com/v1.0/me/sendMail', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: { subject, body: { contentType: 'Text', content: body }, toRecipients: [{ emailAddress: { address: to } }] },
        saveToSentItems: true,
      }),
    });
    if (!res.ok) throw new Error('Microsoft Graph HTTP ' + res.status);
    return 'sent';
  }
  throw new Error('Sending is not supported for ' + providerId);
}

// List recent messages that look like broker replies: [{id, from, subject, date}].
export async function scanReplies(providerId, token, max = 15) {
  const out = [];
  if (providerId === 'google') {
    const q = encodeURIComponent(`(from:(privacy OR dpo OR gdpr OR ccpa OR dsar OR optout OR opt-out OR removal) OR subject:(privacy OR deletion OR "data request")) in:anywhere`);
    const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=' + max + '&q=' + q, { headers: { Authorization: 'Bearer ' + token } });
    if (!res.ok) throw new Error('Gmail API HTTP ' + res.status);
    const data = await res.json();
    for (const m of data.messages || []) {
      const metaRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/' + encodeURIComponent(m.id) + '?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date', { headers: { Authorization: 'Bearer ' + token } });
      const meta = await metaRes.json();
      const h = Object.fromEntries(((meta.payload && meta.payload.headers) || []).map(x => [x.name.toLowerCase(), x.value]));
      out.push({ id: m.id, from: h.from || '', subject: h.subject || '', date: h.date || '' });
    }
    return out;
  }
  if (providerId === 'microsoft') {
    const url = 'https://graph.microsoft.com/v1.0/me/messages?$top=' + max + '&$search=' + encodeURIComponent('"' + SEARCH_QUERY + '"') +
      '&$select=' + encodeURIComponent('id,subject,from,receivedDateTime,bodyPreview');
    const res = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
    if (!res.ok) throw new Error('Microsoft Graph HTTP ' + res.status);
    const data = await res.json();
    for (const m of data.value || []) {
      out.push({
        id: m.id,
        from: (m.from && m.from.emailAddress && m.from.emailAddress.address) || (m.from && m.from.emailAddress && m.from.emailAddress.name) || '',
        subject: m.subject || '', date: m.receivedDateTime || '',
      });
    }
    return out;
  }
  throw new Error('Scanning is not supported for ' + providerId);
}

// Fetch the readable text of one message found by scanReplies.
export async function getReplyText(providerId, token, id) {
  if (providerId === 'google') {
    const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/' + encodeURIComponent(id) + '?format=full', { headers: { Authorization: 'Bearer ' + token } });
    if (!res.ok) throw new Error('Gmail API HTTP ' + res.status);
    const full = await res.json();
    return gmailText(full.payload) || '';
  }
  if (providerId === 'microsoft') {
    const res = await fetch('https://graph.microsoft.com/v1.0/me/messages/' + encodeURIComponent(id) + '?$select=' + encodeURIComponent('subject,body,bodyPreview,from'), { headers: { Authorization: 'Bearer ' + token } });
    if (!res.ok) throw new Error('Microsoft Graph HTTP ' + res.status);
    const msg = await res.json();
    const body = msg.body || {};
    if (/html/i.test(body.contentType || '')) return stripHtml(body.content) || msg.bodyPreview || '';
    return body.content || msg.bodyPreview || '';
  }
  throw new Error('Reading messages is not supported for ' + providerId);
}
