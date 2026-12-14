const messages = {
  PAYMENT_PENDING: 'Waiting for Dodo to confirm the payment. Check again in a few seconds.',
  INVALID_CLAIM: 'Start the checkout again from this browser.',
  INVALID_TOKEN: 'The audit pass token is invalid.',
  PASS_USED: 'This pass already audited a different submission. Paste the original text to download its manifest again.',
  AUDIT_IN_PROGRESS: 'An audit for this pass is in progress. Try again in a few seconds.',
  INPUT_LIMIT: 'Enter up to 30 nonempty lines and 16 KB of text, with at most 30 citations.',
  NO_CITATIONS: 'Add at least one DOI or a title followed by a vertical bar and year. Your pass is still available.',
  OPENALEX_UNAVAILABLE: 'OpenAlex is temporarily unavailable. Your pass is still available. Try again shortly.',
  AUDIT_UNAVAILABLE: 'The Citation Audit service is unavailable. Try again later.'
};
const judgments = {
  doi_found:'DOI found',
  citation_match:'DOI, title and year match',
  citation_mismatch:'DOI found with different title or year',
  identifier_mismatch:'DOI mismatch',
  not_found:'DOI absent from OpenAlex',
  title_year_match:'Exact title and year match',
  ambiguous:'More than one possible match',
  no_exact_match:'No exact title and year match',
  needs_identifier:'Needs a DOI or a title and year'
};
const el = selector => document.querySelector(selector);
const claimStore = 'kata.audit.checkout.v1';
const returnParams = new URLSearchParams(location.search);
const returnedPaymentId = returnParams.get('payment_id') ?? '';
if (/^pay_[A-Za-z0-9_-]{8,100}$/.test(returnedPaymentId) && !['failed','cancelled'].includes(returnParams.get('status'))) {
  const previous = pendingCheckout();
  if (previous) {
    try { sessionStorage.setItem(claimStore, JSON.stringify({...previous, paymentId:returnedPaymentId})); } catch {}
  }
}
if (location.search) history.replaceState(null, '', location.pathname);
let activeToken = '';
let config;

function status(message, error = false) {
  const line = el('#audit-status');
  line.textContent = message;
  line.dataset.error = String(error);
}

async function call(body, token) {
  const response = await fetch('/api/citation-audit', {
    method:'POST', headers:{'Content-Type':'application/json', ...(token ? {Authorization:'Bearer ' + token} : {})},
    body:JSON.stringify(body)
  });
  const result = await response.json();
  if (!result.ok) throw Error(result.error);
  return result;
}

function pendingCheckout() {
  try { return JSON.parse(sessionStorage.getItem(claimStore)); } catch { return null; }
}

function makeKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/, '');
}

function showAudit(token) {
  activeToken = token;
  el('#pass-token').value = token;
  el('#audit-purchase').hidden = true;
  el('#audit-editor').hidden = false;
  el('#audit-input').focus();
  status('Audit pass unlocked. You can copy the token before closing this tab.');
}

async function claimPass() {
  const checkout = pendingCheckout();
  if (!checkout?.key || !checkout.paymentId) { status('Return to the tab where you started checkout.', true); return; }
  const button = el('#audit-claim');
  button.disabled = true;
  status('Checking payment…');
  try {
    const {token} = await call({action:'claim', key:checkout.key, paymentId:checkout.paymentId});
    showAudit(token);
  } catch (error) {
    status(messages[error.message] ?? messages.AUDIT_UNAVAILABLE, error.message !== 'PAYMENT_PENDING');
  } finally {
    button.disabled = false;
  }
}

function startCheckout() {
  if (!config?.ready) return;
  const key = makeKey();
  try { sessionStorage.setItem(claimStore, JSON.stringify({key})); }
  catch { status('Allow browser session storage to start checkout.', true); return; }
  void beginCheckout(key);
}

async function beginCheckout(key) {
  const button = el('#audit-buy');
  button.disabled = true;
  try {
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)));
    const checkoutId = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
    const checkoutOrigin = config.mode === 'test'
      ? 'https://test.checkout.dodopayments.com' : 'https://checkout.dodopayments.com';
    const checkout = new URL('/buy/' + config.productId, checkoutOrigin);
    checkout.search = new URLSearchParams({
      quantity:'1', redirect_url:location.origin + '/pricing', showDiscounts:'false',
      paymentCurrency:'USD', showCurrencySelector:'false', metadata_kata_claim:checkoutId
    }).toString();
    location.assign(checkout.href);
  } catch {
    button.disabled = false;
    status('Could not open Dodo checkout. Try again.', true);
  }
}

function saveManifest(manifest) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(manifest, null, 2)], {type:'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'kata-citation-audit.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function showResults(manifest) {
  const data = JSON.parse(manifest.payload);
  const list = el('#audit-rows');
  list.replaceChildren();
  for (const entry of data.entries) {
    const item = document.createElement('li');
    const label = document.createElement('strong');
    label.textContent = 'Line ' + entry.line + ' · ' + judgments[entry.status];
    item.append(label);
    if (entry.doi) {
      const citation = document.createElement('span');
      citation.textContent = entry.doi;
      item.append(citation);
    }
    if (entry.work) {
      const link = document.createElement('a');
      link.href = entry.work.id;
      link.textContent = entry.work.title;
      item.append(link);
    }
    list.append(item);
  }
  el('#audit-download').onclick = () => saveManifest(manifest);
  el('#audit-results').hidden = false;
  status('Audit complete. Download the signed manifest.');
}

el('#audit-buy').addEventListener('click', startCheckout);
el('#audit-claim').addEventListener('click', claimPass);
el('#audit-resume').addEventListener('submit', async event => {
  event.preventDefault();
  const input = el('#resume-token');
  const token = input.value.trim();
  if (!/^kata_audit_(?:test|live)_[A-Za-z0-9_-]{43}$/.test(token)) { status(messages.INVALID_TOKEN, true); return; }
  const button = event.currentTarget.querySelector('button');
  button.disabled = true;
  try {
    await call({action:'access'}, token);
    input.value = '';
    showAudit(token);
  } catch (error) {
    status(messages[error.message] ?? messages.AUDIT_UNAVAILABLE, true);
  } finally {
    button.disabled = false;
  }
});
el('#copy-pass').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(activeToken);
    status('Audit pass token copied.');
  } catch {
    el('#pass-token').type = 'text';
    el('#reveal-pass').textContent = 'Mask token';
    el('#reveal-pass').setAttribute('aria-pressed', 'true');
    el('#pass-token').select();
    status('Clipboard access is unavailable. Copy the selected token manually.', true);
  }
});
el('#reveal-pass').addEventListener('click', event => {
  const field = el('#pass-token');
  const reveal = field.type === 'password';
  field.type = reveal ? 'text' : 'password';
  event.currentTarget.textContent = reveal ? 'Mask token' : 'Show token';
  event.currentTarget.setAttribute('aria-pressed', String(reveal));
});
el('#audit-form').addEventListener('submit', async event => {
  event.preventDefault();
  const button = el('#audit-run');
  const input = el('#audit-input');
  button.disabled = true;
  input.readOnly = true;
  el('#audit-results').hidden = true;
  status('Checking citations with OpenAlex…');
  try {
    const {manifest} = await call({action:'audit', input:input.value}, activeToken);
    showResults(manifest);
  } catch (error) {
    status(messages[error.message] ?? messages.AUDIT_UNAVAILABLE, true);
  } finally {
    input.readOnly = false;
    button.disabled = false;
  }
});

try {
  const response = await fetch('/api/citation-audit', {cache:'no-store'});
  config = await response.json();
  if (!config.ready || !['test','live'].includes(config.mode)) throw Error();
  el('#audit-mode').hidden = config.mode !== 'test';
  el('#audit-buy').textContent = config.mode === 'test' ? 'Open test checkout' : 'Buy audit pass';
  el('#audit-buy').disabled = false;
  const checkout = pendingCheckout();
  el('#audit-claim').hidden = !checkout?.paymentId;
  el('#audit-claim').disabled = !checkout?.paymentId;
  if (checkout?.paymentId) {
    // Avoid starting a second payment after a checkout return.
    el('#audit-buy').hidden = true;
    await claimPass();
  } else status('');
} catch {
  status(messages.AUDIT_UNAVAILABLE, true);
}
