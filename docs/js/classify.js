// Reply classification: client-side port of the key rules in
// src/fuck_data_brokers/replies.py. DOM-free so it can be unit-tested under Node.
// Order matters: the first match wins, mirroring the Python REPLY_RULES.

const SUPPRESSION = /\b(?:suppressed|opted[- ]out|do.not.sell|do.not.share)\b/i;
const DONE = /\b(?:deleted|removed|erased|successfully processed|honou?red|actioned)\b/i;
const NOTHING = /\b(?:no (?:matching )?(?:records?|data|information|personal data)|do not (?:hold|have|store)|(?:unable|could not|failed) to (?:locate|find)|could not (?:locate|find)|did not (?:locate|find))\b/i;
const WANTS_ID = /\b(?:government[- ]?issued|photo id|driver.?s license|passport|identity document|proof of identity|copy of (?:your )?id|government id)\b/i;
const USE_FORM = /\b(?:web form|online form|privacy form|privacy portal|use our form|privacy request form)\b/i;
const WANTS_DETAILS = /\b(?:need|require|provide|send).{0,40}(?:additional|more|further).{0,40}(?:information|details|identifiers)|postal address|date of birth|full name\b/i;
const REFUSED = /\b(?:unable to (?:process|verify)|cannot (?:process|verify)|declined|denied|refuse|reject|not (?:subject to|covered by)|exempt)\b/i;
const RECEIVED = /\b(?:received|acknowledge|thank you for|ticket|case (?:number|id)|will be (?:processed|deleted|removed)|in progress|pending|under review)\b/i;
const BOUNCED = /\b(?:undeliverable|delivery (?:status|has failed)|could not be delivered|mailbox (?:unavailable|not found)|user unknown|no such (?:user|recipient)|recipient address rejected|mailer-daemon)\b/i;
const CLICK_LINK = /\b(?:click|follow|open).{0,30}(?:link|button)|verification (?:link|code)|confirm your e.?mail\b/i;
const MOVED = /\b(?:instead|wrong (?:email|address)|incorrect (?:email|address)|send .{0,20}to|directed to|privacy@|dpo@)\b/i;

export const MEANING = {
  bounced: 'Your letter bounced — the address is dead; find a privacy address or form on their site.',
  done: 'They say it is done. A claim, not proof, but it is the answer you wanted.',
  suppressed: 'They report a successful opt-out or suppression. Deletion unconfirmed.',
  no_record: 'They say they hold nothing on you. Fine.',
  wants_id: 'They want your ID. Do not send one.',
  use_form: 'They want you to use a form or portal. Check what it asks for first.',
  wants_details: 'They want more details before deleting.',
  refused: 'They refused. Answer once; if refused again, send the final 7-day notice.',
  click_link: 'They want you to click a confirmation link. Never click for you — decide yourself.',
  moved: 'They want the request sent to a different address.',
  received: 'Automatic “we got it”. The clock keeps running.',
  unclear: 'I cannot tell. Read it yourself.',
};

export function classify(text) {
  const t = text;
  if (BOUNCED.test(t)) return { kind: 'bounced' };
  if (DONE.test(t)) return { kind: 'done' };
  if (SUPPRESSION.test(t)) return { kind: 'suppressed' };
  if (NOTHING.test(t)) return { kind: 'no_record' };
  if (WANTS_ID.test(t)) return { kind: 'wants_id' };
  if (USE_FORM.test(t)) return { kind: 'use_form' };
  if (WANTS_DETAILS.test(t)) return { kind: 'wants_details' };
  if (REFUSED.test(t)) return { kind: 'refused' };
  if (CLICK_LINK.test(t)) return { kind: 'click_link' };
  if (MOVED.test(t)) return { kind: 'moved' };
  if (RECEIVED.test(t)) return { kind: 'received' };
  return { kind: 'unclear' };
}
