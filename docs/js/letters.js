// Letter generation: a client-side port of src/fuck_data_brokers/templates.py.
// Produces the same subjects and bodies as the CLI tool, using the ported law
// and opt-out data in docs/data/laws.js and docs/data/optouts.js.
// Nothing here leaves the browser.

import { PLACES, LAW_NAME, LAW_TEXT, REGULATOR, NOTICE_DAYS } from '../data/laws.js';
import { REQUESTS, PROFILE, TAIWAN_PROFILE, filled, template as optoutsTemplate } from '../data/optouts.js';

// Regional place keys used by the CLI (china/hong_kong/macao/taiwan) -> opt-out data codes.
const REGIONAL_PLACES = { china: 'cn', hong_kong: 'hk', macao: 'mo', taiwan: 'tw' };

const DAY_MS = 24 * 60 * 60 * 1000;
// Tests may pin the date with globalThis.__FDB_TODAY__ = 'YYYY-MM-DD'.
const today = () => globalThis.__FDB_TODAY__ || new Date().toISOString().slice(0, 10);
const addDays = (isoDay, days) => new Date(new Date(isoDay + 'T00:00:00Z').getTime() + days * DAY_MS).toISOString().slice(0, 10);
const daysBetween = (earlierIso, laterIso) => {
  if (!earlierIso) return 1;
  const a = new Date(earlierIso + 'T00:00:00Z').getTime();
  const b = new Date(laterIso + 'T00:00:00Z').getTime();
  return Math.max(1, Math.round((b - a) / DAY_MS));
};

// --- profile helpers (port of person.py / templates.details) ------------------------

function where(p) {
  return ['city', 'region', 'country']
    .filter(k => p && p[k])
    .map(k => p[k])
    .join(', ');
}

function ownEmails(p) {
  return [p.email || '', ...(p.email2 ? String(p.email2).split(',').map(a => a.trim()) : [])].filter(Boolean);
}

// Port of person.lookup_emails: the addresses a broker is given to find you by.
// A mailbox used only for privacy requests is never one of them.
function lookupEmails(p) {
  const list = (p.reply_only && p.email2) ? String(p.email2).split(',').map(a => a.trim()) : ownEmails(p);
  return list.filter(Boolean);
}

function details(p) {
  const lines = ['  Full legal name: ' + (p.name || ''), '  Email address: ' + lookupEmails(p)[0]];
  for (const address of lookupEmails(p).slice(1)) lines.push('  Other email address: ' + address);
  const loc = where(p);
  if (loc) lines.push('  Location (no street address): ' + loc);
  if (p.phone) lines.push('  Phone number I have with you: ' + p.phone);
  return lines;
}

function replyOnlyNote(p) {
  if (!p.reply_only) return '';
  return 'I am writing from ' + p.email + ', an address I use only for privacy requests. ' +
    'It is not in your records; please do not add it to them or link it to me, and use it only to reply to this request.';
}

function isRegional(place) {
  return place in REGIONAL_PLACES;
}

// --- law text with the same date-based exceptions as laws.request_text -----------

function requestText(law) {
  const d = today();
  // India DPDP: before the Act's erasure provisions take effect (13 May 2027) a simpler policy request is used.
  if (law === 'dpdp' && d < '2027-05-13') {
    return ('I live in India. Under your privacy policy, please delete my personal data, stop sharing it '
      + 'and confirm in writing. I withdraw any consent I gave you to use or share it.');
  }
  // Montenegro me_pdpl: after the new Law takes effect (19 Mar 2027) fall back to the generic policy text.
  if (law === 'me_pdpl' && d >= '2027-03-19') {
    return (PROFILE.en && PROFILE.en[1]) || '';
  }
  return (LAW_TEXT && LAW_TEXT[law]) || '';
}

// --- letter text constants (port of templates.py) --------------------------------

const BROKER_ASK = 'This request covers all records you hold about me, not just a single listing. Please locate only records matching me and the details below; do not affect people who share my name. Delete matching personal information, opt me out of its sale or sharing, and keep only the minimum suppression record needed to prevent re-listing. If you hold no matching record, please confirm that.';
const APP_KEEP = 'I am limiting this request. I hold or may hold an account with you, and I am not asking you to close it or to delete what I keep in it. Please apply the request above to the personal information you hold about me outside that account, such as information obtained from other companies, from other websites and apps, or from other people, and to any sale, sharing or use of my personal information for targeted advertising. If you hold nothing of that kind, please confirm that.';
const TEL_KEEP = ('I am limiting this request. I am, or was, your customer, and I am not asking you to close my account, end my service, or delete what you need to provide it, '
  + 'bill me or meet a legal duty. Please apply the request above as follows. Stop selling and sharing my personal information, and stop using it for targeted '
  + 'advertising or in any advertising, marketing, analytics or insights program, including one I was placed in by default. Do not use my call records, my location '
  + 'or the other information your network holds about my use of it to market to me or to anyone else, and treat this as my opt-out from that use{cpni}. I withdraw any '
  + 'consent I gave to those uses. Remove me from your telemarketing, direct mail, marketing email and text lists. Leave my information out of anything you sell, license '
  + 'or share with other companies. Please apply this to every line and service on my account, and confirm what you changed.');
const CPNI = ' (my customer proprietary network information, or CPNI)';
const TEL_FORM = ('Opt me out of the sale and sharing of my personal information and of targeted advertising, and do not use my call records or location to market to me. '
  + 'Keep my account and service as they are.');
const APP_ALL = 'This request covers everything: any account registered to the email address below, everything in it, and any other personal information you hold about me. I understand that this closes the account and cannot be undone. If you need me to confirm it from inside the account, tell me how.';

const ANSWERS = {
  form_broken: 'I could not complete your form or open the verification link. Please send a working link or tell me how to complete this request by email. Please keep the original request open.',
  form_details: 'You have asked for additional personal information that I do not wish to provide. Please use the details in my original request and the information you already hold. If you need another way to verify the request, please offer one by email and explain what is necessary.',
  use_form: 'You have directed this request to your web form or portal. I made it in writing to this address, which you publish for privacy matters. Please act on it using the details in my original request and the information you hold. If you will not accept a request by email, reply stating the legal requirement you rely on.',
  wants_id: 'You have asked for an identity document. I do not agree to send one. Please verify this request from the details already provided and the information you hold. At the least, act on it as a request to stop publishing, selling and sharing the personal information that matches those details; that part discloses nothing to the requester. If you will not act without a document, reply stating the specific legal requirement you rely on.',
  wants_details: 'Please act on my request using the details I provided and the information you already hold. If you need more information, please offer a way to proceed without it. If you found no matching record, a brief confirmation is enough.',
  refused: 'You have declined this request. Please act on it at least as a request to stop publishing, selling and sharing the personal information that matches the details I provided. If you will not, reply stating the specific legal requirement you rely on.',
};
const CCPA_OPT_OUT = "California's regulations (11 CCR section 7026) do not allow a business to require a verifiable consumer request for an opt-out of sale or sharing.";
const ID_WALL = 'Your web form will not accept this request without a government identity document, which I do not agree to provide. This letter is my request, made in writing to the address you publish for privacy matters.';

// --- regional body (cn / hk / mo / tw) --------------------------------------------

function regionalBody(profile, law, ref, broker) {
  const code = REGIONAL_PLACES[profile.place];
  if (!code) return '';
  const group = REQUESTS[code];
  if (!group) return '';
  const language = Object.keys(group)[0];
  const local = code === 'tw' ? TAIWAN_PROFILE : PROFILE[language];
  const lookup = lookupEmails(profile).join(', ');
  const kind = (broker && broker.category) || '';
  const join = (xs) => xs.filter(Boolean).join('\n\n');

  if (kind === 'advertising') {
    return join([
      '請停止使用或分享與我在此表格中核實的資料相關的個人資料作個人化廣告用途。請刪除相關的廣告檔案，並確認處理結果。',
      'Please stop using or sharing my information for personalised advertising. Delete the advertising profile '
      + 'associated with the details I verify on this form and confirm the result.',
      'Reference ' + ref,
    ]);
  }
  if (kind === 'device') {
    return join([
      '本人希望退出贵方的终端设备数据分析和个性化营销，撤回对这些用途的同意。请停止为此收集和使用本人设备数据。'
      + '如需识别设备，请提供官方安全核验入口或应用内操作步骤。此邮箱仅用于回复，请勿将其与设备关联。请勿注销账号。',
      'I withdraw consent to device analytics and personalised marketing. Please stop collecting and using my device data for these purposes. '
      + 'If you need to identify a device, please provide secure verification or in-app steps. Use this mailbox for replies only. Leave my account open.',
      'Reference ' + ref,
    ]);
  }
  if (kind === 'number') {
    const number = profile.regional_number || '';
    if (code === 'cn') {
      return join([
        '请核查我在本表中提交的本人号码及其标记。如标记有误，请更正或移除该标记。请告知核查结果。',
        'Please review the label on my own number entered on this form. Please correct or remove any inaccurate label and confirm the result.',
        'Reference ' + ref,
      ]);
    }
    const cnPart = number
      ? '請覆核下列本人使用的電話號碼。請移除公開顯示的個人資料及不正確的標記。如須核實號碼持有人身分，請提供安全的驗證方式。'
      : '請覆核原申請中本人電話號碼的標記，並提供安全的身分核實方式。';
    return join([cnPart, number,
      'Please review my own number, remove publicly displayed personal details and correct any inaccurate label. '
      + 'Please tell me how to verify ownership securely. Use my email only to respond.',
      'Reference ' + ref]);
  }
  if (kind === 'verification') {
    return join([
      '请从我选定的企业页面移除误用的本人联系方式。我会在贵方网站核验该联系方式。',
      'Please remove my contact details from the incorrect company listings I select after verifying the contact on your site.',
      'Reference ' + ref,
    ]);
  }
  if (kind === 'directory') {
    const localRequest = code === 'cn'
      ? '请从我所指的名录页面移除我的个人联系方式，并停止将其用于营销。'
      : '請從指定的名錄頁面移除我的個人聯絡資料，並停止用於推廣。';
    return join([localRequest,
      'Please remove my personal contact details from the listing I identify and stop using them for marketing.',
      'Reference ' + ref]);
  }
  if (kind === 'contacts') {
    return join([TAIWAN_PROFILE[0], lookup,
      'Please remove my personal business contact details from your Taiwan business contact database and confirm removal. '
      + 'Leave company information and credit records unchanged.',
      replyOnlyNote(profile), profile.name, 'Reference ' + ref]);
  }
  if (kind === 'listing') {
    return join(['请仅为核查本次申请使用以下邮箱：' + lookup + '。如贵方在企业名录、人员档案或销售线索中提供了我的联系方式，请停止展示和提供，并防止再次收录。'
      + '如需其他信息，请先告知核验方式。本人不要求更改企业登记、他人资料或注销账号。',
      'If my contact details appear in a company listing, personal profile or sales lead, please suppress them and prevent re-listing. '
      + 'Use the email details above only to locate my record. Leave the official register, other people\u2019s records and my account intact.',
      replyOnlyNote(profile), profile.name, 'Reference ' + ref]);
  }
  if (broker && broker.category === 'marketing') {
    const request = code === 'cn'
      ? '请将我的个人联系方式从贵方对外提供的企业营销名单中移除。本申请仅涉及营销名单，无需更改信用、合规或登记记录。'
      : '請將我的個人聯絡資料從貴機構提供予客戶的商業促銷名單中移除。本要求只涉及促銷名單，毋須更改信貸、合規或登記紀錄。';
    return join([request, lookup,
      'Please exclude my business contact details from all lists licensed for B2B marketing. '
      + 'Please confirm suppression. I am not disputing any credit, compliance or registration record.',
      replyOnlyNote(profile), profile.name, 'Reference ' + ref]);
  }

  const requestGroup = REQUESTS[code][language];
  const profileBody = filled(local[1], lookup);
  return join([
    requestGroup[0], requestGroup[1], profileBody,
    requestText(law), filled(PROFILE.en[1], lookup),
    replyOnlyNote(profile), profile.name, 'Reference ' + ref]);
}

function localReply(profile, request, kind) {
  const code = REGIONAL_PLACES[profile.place];
  const [, body] = optoutsTemplate(code, null, kind);
  return filled(body, today() + ' (' + request.ref + ')');
}

function telKeep(broker) {
  const cpni = (broker.only || []).includes('us_other') ? CPNI : '';
  return TEL_KEEP.replace('{cpni}', cpni);
}

// --- first letter ------------------------------------------------------------------

export function firstLetter(profile, broker, law, ref, everything) {
  const place = profile && profile.place;
  if (isRegional(place)) {
    const titles = {
      listing: '申请屏蔽本人联系方式',
      device: '申请退出终端设备数据分析',
      number: '申請覆核本人號碼標記',
      contacts: '申請移除個人商業聯繫資料',
    };
    if (broker.category && titles[broker.category]) {
      return { subject: titles[broker.category] + ' / Privacy Request [' + ref + ']',
        body: regionalBody(profile, law, ref, broker) };
    }
    const kind = broker.category === 'marketing' ? 'marketing' : 'profile';
    const title = optoutsTemplate(REGIONAL_PLACES[place], null, kind)[0];
    return { subject: title + ' / Privacy Request [' + ref + ']',
      body: regionalBody(profile, law, ref, broker) };
  }
  const base = broker.request_subject || ((LAW_NAME[law] || 'Deletion request') + ' from ' + profile.name);
  const subject = base + ' [' + ref + ']';
  let middle;
  if (everything === 'tel') middle = telKeep(broker);
  else if (everything === null || everything === undefined) middle = BROKER_ASK;
  else if (everything === true) middle = APP_ALL;
  else middle = APP_KEEP;
  const body = [
    'To the privacy contact at ' + broker.name + ',',
    'I am ' + profile.name + '. This is my own request about my own personal information.',
    requestText(law),
    middle,
    'Details, provided only so that you can locate my records:\n' + details(profile).join('\n'),
    replyOnlyNote(profile),
    'Please reply to this address with confirmation of the action taken and the date it was completed, or the specific reason any part of this request is declined. Please do not use these details for any purpose other than processing this request.',
    'Reference ' + ref + '.',
    profile.name,
  ].filter(Boolean).join('\n\n');
  return { subject, body };
}

// --- reminder ----------------------------------------------------------------------

export function reminderLetter(profile, broker, law, request) {
  const local = [];
  if (profile.place && isRegional(profile.place)) {
    if (broker.mode === 'named') {
      const isChina = profile.place === 'china';
      local.push(isChina
        ? '请确认原申请的处理进度。如不能办理，请说明原因。'
        : '請確認原有要求的處理進度。如未能辦理，請說明原因。');
    } else {
      local.push(localReply(profile, request, 'followup'));
    }
  }
  if (broker.regional && ['device', 'number', 'verification'].includes(broker.category)) {
    return {
      subject: 'Re: ' + request.subject,
      body: [...local, 'Please confirm the status of my original request ' + request.ref + '. If any verification is outstanding, '
        + 'please explain how to complete it securely.'].filter(Boolean).join('\n\n'),
    };
  }
  const days = daysBetween(request.sent_at, today());
  const tail = request.state === 'sent' ? ' and I have no answer.' : ', and you have not confirmed that it was carried out.';
  return {
    subject: 'Re: ' + request.subject,
    body: [...local,
      'To the privacy contact at ' + broker.name + ',',
      'I sent you a privacy request on ' + request.sent_at + ' (reference ' + request.ref + '). That was ' + days + ' days ago' + tail,
      'Please act on it now and confirm the action taken and the date, or state the specific reason any part is declined. If you hold no record matching the details in that request, a reply saying so settles it.',
      profile.name,
    ].filter(Boolean).join('\n\n'),
  };
}

// --- answer to an excuse (counter-letter) ------------------------------------------

export function answerLetter(profile, broker, law, request, kind) {
  const parts = ['To the privacy contact at ' + broker.name + ',', '',
    'This concerns my privacy request ' + request.ref + ' of ' + request.sent_at + '.', '',
    ANSWERS[kind]];
  if (broker.regional && broker.mode === 'named' && (kind === 'wants_id' || kind === 'refused')) {
    parts[parts.length - 1] = ('Please review only the contact details and purpose specified in my original request. '
      + 'Please explain any refusal or offer a way to verify the request without sending an identity document.');
  }
  if (profile.place && isRegional(profile.place) && kind === 'wants_id') {
    parts = [localReply(profile, request, 'verify'), ''].concat(parts);
  }
  if (law === 'ccpa' && (kind === 'wants_id' || kind === 'refused')) {
    parts.push('', CCPA_OPT_OUT);
  }
  const signature = (broker.regional && ['device', 'number', 'verification'].includes(broker.category))
    ? [] : ['', profile.name];
  return { subject: 'Re: ' + request.subject, body: parts.concat(signature).join('\n') };
}

// --- partial / search-again follow-ups ---------------------------------------------

export function partialLetter(profile, broker, request, kind, missing) {
  const said = { done: 'confirmed that it was carried out', no_record: 'said you hold no record' }[kind];
  const those = missing.length < 3 ? missing.join(' and ')
    : missing.slice(0, -1).join(', ') + ' and ' + missing[missing.length - 1];
  return {
    subject: 'Re: ' + request.subject,
    body: [
      'To the privacy contact at ' + broker.name + ',', '',
      'This concerns my privacy request ' + request.ref + ' of ' + request.sent_at + '.', '',
      'You ' + said + ' for some of the email addresses I gave you, but not for ' + (missing.length === 1 ? 'this one' : 'these') + ': ' + those + '. '
      + 'My request covers every address in it. Please apply it to ' + (missing.length === 1 ? 'that address' : 'those addresses') + ' too and confirm, '
      + 'or confirm that you hold no record under ' + (missing.length === 1 ? 'it' : 'them') + '.', '',
      profile.name,
    ].join('\n'),
  };
}

export function searchAgainLetter(profile, broker, request, given) {
  const those = given.length < 3 ? given.join(' and ') : given.slice(0, -1).join(', ') + ' and ' + given[given.length - 1];
  const replyOnlyHint = profile.reply_only
    ? 'The address I am writing from is one I use only for privacy requests, so a search by it alone will not find my records. '
    : '';
  return {
    subject: 'Re: ' + request.subject,
    body: [
      'To the privacy contact at ' + broker.name + ',', '',
      'This concerns my privacy request ' + request.ref + ' of ' + request.sent_at + '.', '',
      'You said you found no data under an email address. My request also gave my full name, ' + profile.name + ', and '
      + (given.length === 1 ? 'this email address: ' : 'these email addresses: ') + those + '. '
      + replyOnlyHint
      + 'Please search by all the details in my request, including my full name, and act on any record that matches me. '
      + 'If you have already done so, or still find nothing, a reply saying so settles it.', '',
      profile.name,
    ].join('\n'),
  };
}

// --- final 7-day notice ------------------------------------------------------------

export function finalNotice(profile, broker, law, request) {
  const regulator = (REGULATOR[law] && REGULATOR[law][0]) || '';
  if (!regulator) {
    throw new Error('No complaint route for ' + law + '.');
  }
  const deadline = addDays(today(), NOTICE_DAYS);
  return {
    subject: 'Re: ' + request.subject,
    body: [
      'To the privacy contact at ' + broker.name + ',',
      'This concerns my privacy request ' + request.ref + ' of ' + request.sent_at + '. You have declined it again.',
      'I would like to settle this with you directly. Please act on the request, or reply with a way to verify it that I can complete by email, by ' + deadline + '.',
      'If the request is still refused after that date, I will file a complaint about this refusal with ' + regulator + ' and will include this request and your replies.',
      'If you hold no record matching the details I provided, a reply saying so settles this request.',
      profile.name,
    ].join('\n\n'),
  };
}

// --- form text ---------------------------------------------------------------------

export function formText(profile, law, ref, key) {
  const place = profile && profile.place;
  if (place && isRegional(place)) {
    return regionalBody(profile, law, ref, key ? { category: key } : undefined);
  }
  if (key === 'more-serasa') {
    return ('Sign in and use section 2 of the preferences page. Choose “Quero interromper” to stop '
      + 'sharing and processing for targeted offers, then confirm. “Quero retomar” restarts it. '
      + 'This choice leaves your credit records alone.');
  }
  if (key === 'more-marknadsinformation-analys-mia-ab') {
    return ('Use the section “Registerutdrag och DM-spärr” for marketing suppression. '
      + 'The operator asks for Swedish identity details. Review its contact options yourself '
      + 'and keep your personal identity number out of this tool.');
  }
  if (String(key || '').startsWith('tel-')) {
    return TEL_FORM + ' Reference ' + ref + '. ' + profile.name;
  }
  return requestText(law) + ' Please locate only records matching me; do not affect people who share my name. Reference ' + ref + '. ' + profile.name;
}

export { ID_WALL };
