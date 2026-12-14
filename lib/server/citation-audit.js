import {createHash, createHmac, randomBytes, timingSafeEqual} from 'node:crypto';
import {doiPath, queryDoi} from './doi.js';
import {readProviderJson, discardProviderBody} from './provider-response.js';

const claimPattern = /^[A-Za-z0-9_-]{43}$/;
const hashPattern = /^[a-f0-9]{64}$/;
const tokenPattern = /^kata_audit_(?:test|live)_[A-Za-z0-9_-]{43}$/;
const paymentPattern = /^pay_[A-Za-z0-9_-]{8,100}$/;
const maxInputBytes = 16_000;
const maxLines = 30;
const sha256 = value => createHash('sha256').update(value).digest('hex');
const hmac = (key, value) => createHmac('sha256', key).update(value).digest();
const fail = (code, status) => Object.assign(new Error(code), {status});

function billingSecret(env) {
  const value = env.DODO_PAYMENTS_WEBHOOK_KEY;
  if (typeof value !== 'string' || !/^(?:whsec_)?[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  const key = Buffer.from(value.replace(/^whsec_/, ''), 'base64');
  return key.length >= 16 ? key : null;
}

function isReady(env) {
  return Boolean(env.KATA_CITATION_DB && typeof env.KATA_CITATION_SECRET === 'string' &&
    env.KATA_CITATION_SECRET.length >= 43 && billingSecret(env) && signingKeys(env) &&
    ['test','live'].includes(env.DODO_MODE) && /^pdt_[A-Za-z0-9_-]{8,100}$/.test(env.DODO_PRODUCT_ID ?? ''));
}

function signingKeys(env) {
  try {
    const {kty, crv, x, y, d} = JSON.parse(env.KATA_AUDIT_SIGNING_KEY);
    if (kty !== 'EC' || crv !== 'P-256' || ![x, y, d].every(value =>
      typeof value === 'string' && claimPattern.test(value))) return null;
    const publicKey = {kty, crv, x, y};
    return {publicKey, privateKey:{...publicKey, d}};
  } catch {
    return null;
  }
}

function accessToken(env, paymentId, checkoutId) {
  return 'kata_audit_' + env.DODO_MODE + '_' +
    hmac(env.KATA_CITATION_SECRET, JSON.stringify(['token', paymentId, checkoutId])).toString('base64url');
}

function tokenHash(env, token) {
  return hmac(env.KATA_CITATION_SECRET, 'audit-token:' + token).toString('hex');
}

function response(value, status = 200, headers = {}) {
  return Response.json(value, {status, headers: {'Cache-Control':'no-store', ...headers}});
}

async function rawBody(request, maxBytes) {
  if (!request.body) throw fail('MISSING_BODY', 400);
  if (Number(request.headers.get('content-length')) > maxBytes) throw fail('BODY_TOO_LARGE', 413);
  const reader = request.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) {
        await reader.cancel().catch(() => {});
        throw fail('BODY_TOO_LARGE', 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, length);
}

function parseJson(bytes) {
  try {
    const body = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(bytes));
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw Error();
    return body;
  } catch {
    throw fail('INVALID_JSON', 400);
  }
}

function verifySignature(request, body, secret) {
  const id = request.headers.get('webhook-id') ?? '';
  const timestamp = request.headers.get('webhook-timestamp') ?? '';
  const signatures = request.headers.get('webhook-signature') ?? '';
  if (!/^[\w-]{1,128}$/.test(id) || !/^\d{10}$/.test(timestamp) || signatures.length > 2048 ||
      Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) > 300) return false;
  const expected = hmac(secret, Buffer.concat([Buffer.from(id + '.' + timestamp + '.'), body]));
  return signatures.split(/\s+/).some(value => {
    if (!/^v1,[A-Za-z0-9+/]{43}=$/.test(value)) return false;
    const actual = Buffer.from(value.slice(3), 'base64');
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  });
}

async function webhook(request, env) {
  const raw = await rawBody(request, 64_000);
  if (!verifySignature(request, raw, billingSecret(env))) throw fail('INVALID_SIGNATURE', 401);
  const {type, data} = parseJson(raw);
  if (type !== 'payment.succeeded') return response({ok:true});
  const cart = data?.product_cart;
  const checkoutId = data?.metadata?.kata_claim;
  const paymentId = data?.payment_id;
  if (data?.status !== 'succeeded' || data.currency !== 'USD' ||
      !Number.isSafeInteger(data.total_amount) || !Number.isSafeInteger(data.tax ?? 0) ||
      (data.tax ?? 0) < 0 || data.total_amount - (data.tax ?? 0) !== 1900 ||
      data.subscription_id || data.subscription_ids?.length || data.refund_status ||
      !Array.isArray(cart) || cart.length !== 1 || cart[0]?.product_id !== env.DODO_PRODUCT_ID ||
      cart[0].quantity !== 1 || cart[0].addons?.length ||
      typeof checkoutId !== 'string' || !hashPattern.test(checkoutId) ||
      typeof paymentId !== 'string' || !paymentPattern.test(paymentId)) {
    return response({ok:true});
  }
  const token = accessToken(env, paymentId, checkoutId);
  await env.KATA_CITATION_DB.prepare(
    'INSERT INTO citation_audit_passes (payment_id, checkout_id, token_hash) VALUES (?, ?, ?) ON CONFLICT DO NOTHING'
  ).bind(paymentId, checkoutId, tokenHash(env, token)).run();
  return response({ok:true});
}

async function claim(env, db, {key, paymentId}) {
  if (typeof key !== 'string' || !claimPattern.test(key)) throw fail('INVALID_CLAIM', 400);
  if (typeof paymentId !== 'string' || !paymentPattern.test(paymentId)) throw fail('INVALID_CLAIM', 400);
  const checkoutId = sha256(key);
  const pass = await db.prepare('SELECT token_hash FROM citation_audit_passes WHERE payment_id = ? AND checkout_id = ?')
    .bind(paymentId, checkoutId).first();
  if (!pass) return response({ok:false,error:'PAYMENT_PENDING'}, 202);
  const token = accessToken(env, paymentId, checkoutId);
  if (tokenHash(env, token) !== pass.token_hash) throw fail('AUDIT_UNAVAILABLE', 503);
  await db.prepare('UPDATE citation_audit_passes SET claimed_at = CURRENT_TIMESTAMP WHERE payment_id = ? AND claimed_at IS NULL')
    .bind(paymentId).run();
  return response({ok:true, token});
}

function normalizedTitle(value) {
  return value.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]+/gu, ' ').trim();
}

function citationLines(input) {
  const lines = input.split(/\r\n?|\n/).map((value, index) => ({number:index + 1, text:value.trim()}))
    .filter(line => line.text);
  if (!lines.length || lines.length > maxLines) throw fail('INPUT_LIMIT', 400);
  return lines;
}

function citationDois(text) {
  const found = new Set();
  for (const match of text.matchAll(/(?:https?:\/\/(?:dx\.)?doi\.org\/)?\b10\.\d{4,9}\/[^\s<>"“”]+/giu)) {
    let candidate = match[0].replace(/[.,;:]+$/, '');
    for (const [open, close] of [['(',')'], ['[',']'], ['{','}']]) {
      while (candidate.endsWith(close) && candidate.split(close).length > candidate.split(open).length) {
        candidate = candidate.slice(0, -1);
      }
    }
    const doi = queryDoi(candidate);
    if (doi) found.add(doi);
  }
  return [...found];
}

async function openAlex(url, env, parentSignal) {
  url.searchParams.set('select', 'id,doi,title,publication_year');
  const deadline = AbortSignal.timeout(6500);
  const signal = AbortSignal.any([deadline, parentSignal]);
  const headers = {Accept:'application/json', 'User-Agent':'KATA-Citation-Audit/3.0'};
  if (env.OPENALEX_API_KEY) headers.Authorization = 'Bearer ' + env.OPENALEX_API_KEY;
  try {
    // Workers support manual redirect handling. Reject redirects below without forwarding the key.
    const result = await fetch(url, {signal, headers, redirect:'manual'});
    if (!result.ok) {
      await discardProviderBody(result);
      if (result.status === 404) return null;
      throw fail('OPENALEX_UNAVAILABLE', 503);
    }
    return await readProviderJson(result, signal, deadline, parentSignal);
  } catch {
    throw fail('OPENALEX_UNAVAILABLE', 503);
  }
}

function evidence(work) {
  if (!/^https:\/\/openalex\.org\/W\d+$/.test(work?.id) || typeof work.title !== 'string') {
    throw fail('OPENALEX_UNAVAILABLE', 503);
  }
  return {id:work.id, doi:queryDoi(work.doi), title:work.title, year:work.publication_year ?? null};
}

async function resolveDoi(doi, env, signal) {
  const url = new URL('https://api.openalex.org/works/https://doi.org/' + doiPath(doi));
  const work = await openAlex(url, env, signal);
  if (!work) return {status:'not_found'};
  const result = evidence(work);
  return {status:result.doi === doi ? 'doi_found' : 'identifier_mismatch', work:result};
}

async function resolveTitle(check, env, signal) {
  if (!check.title) return {status:'needs_identifier'};
  const url = new URL('https://api.openalex.org/works');
  url.searchParams.set('search', check.title);
  url.searchParams.set('filter', 'publication_year:' + check.year);
  url.searchParams.set('per_page', '10');
  const result = await openAlex(url, env, signal);
  if (!Array.isArray(result?.results) || !Number.isSafeInteger(result.meta?.count)) throw fail('OPENALEX_UNAVAILABLE', 503);
  const matches = result.results.filter(work => typeof work?.title === 'string' &&
    normalizedTitle(work.title) === normalizedTitle(check.title) && work.publication_year === check.year);
  if (matches.length > 1 || (matches.length === 1 && result.meta.count > result.results.length)) {
    return {status:'ambiguous'};
  }
  return matches.length ? {status:'title_year_match', work:evidence(matches[0])} : {status:'no_exact_match'};
}

async function manifest(input, env, signal) {
  const rows = citationLines(input).flatMap(line => {
    const base = {line:line.number, sourceSha256:sha256(line.text)};
    const parts = /^(?<title>[^|]{1,240})\s*\|\s*(?<year>\d{4})(?:\s*\|\s*(?<doi>\S+))?$/.exec(line.text)?.groups;
    if (parts) {
      const title = parts.title.trim();
      const doi = parts.doi ? queryDoi(parts.doi) : null;
      if (!normalizedTitle(title) || (parts.doi && !doi)) return [base];
      return [{...base, title, year:Number(parts.year), ...(doi ? {doi} : {})}];
    }
    const dois = citationDois(line.text);
    if (dois.length) return dois.map(doi => ({...base, doi}));
    return [base];
  });
  if (rows.length > maxLines) throw fail('INPUT_LIMIT', 400);
  if (!rows.some(row => row.doi || row.title)) throw fail('NO_CITATIONS', 400);
  const cached = new Map();
  const doiLookups = new Map();
  const entries = [];
  for (const row of rows) {
    const {title, year, ...reference} = row;
    const key = JSON.stringify([row.doi ?? null, title ?? null, year ?? null]);
    if (!cached.has(key)) {
      if (row.doi) {
        if (!doiLookups.has(row.doi)) {
          doiLookups.set(row.doi, await resolveDoi(row.doi, env, signal));
        }
        const result = doiLookups.get(row.doi);
        if (title && result.status === 'doi_found') {
          const matches = normalizedTitle(result.work.title) === normalizedTitle(title) && result.work.year === year;
          cached.set(key, {...result, status:matches ? 'citation_match' : 'citation_mismatch'});
        } else cached.set(key, result);
      } else cached.set(key, await resolveTitle(row, env, signal));
    }
    entries.push({...reference, ...cached.get(key)});
  }
  const payload = JSON.stringify({
    schemaVersion:1, source:'OpenAlex', auditedAt:new Date().toISOString(),
    inputSha256:sha256(input), entries
  });
  const digest = sha256(payload);
  const {privateKey, publicKey} = signingKeys(env);
  const key = await crypto.subtle.importKey('jwk', privateKey, {name:'ECDSA', namedCurve:'P-256'}, false, ['sign']);
  const signature = await crypto.subtle.sign({name:'ECDSA', hash:'SHA-256'}, key, new TextEncoder().encode(payload));
  return {payload, sha256:digest, signature:{
    algorithm:'ECDSA-P256-SHA256', encoding:'base64url-p1363',
    publicKey, value:Buffer.from(signature).toString('base64url')
  }};
}

function bearerHash(request, env) {
  const token = /^Bearer ([^ ]+)$/i.exec(request.headers.get('authorization') ?? '')?.[1] ?? '';
  if (!tokenPattern.test(token) || !token.startsWith('kata_audit_' + env.DODO_MODE + '_')) {
    throw fail('INVALID_TOKEN', 401);
  }
  return tokenHash(env, token);
}

async function audit(request, env, db, body) {
  const digest = bearerHash(request, env);
  const input = body.input;
  if (typeof input !== 'string' || !input.isWellFormed() || Buffer.byteLength(input) > maxInputBytes) {
    throw fail('INPUT_LIMIT', 400);
  }
  citationLines(input);
  const inputHash = sha256(input);
  const pass = await db.prepare('SELECT result_json, input_hash FROM citation_audit_passes WHERE token_hash = ?')
    .bind(digest).first();
  if (!pass) throw fail('INVALID_TOKEN', 401);
  if (pass.result_json) {
    if (pass.input_hash !== inputHash) throw fail('PASS_USED', 409);
    return response({ok:true, manifest:JSON.parse(pass.result_json)});
  }

  const lease = randomBytes(16).toString('hex');
  const started = Date.now();
  const reserved = await db.prepare(
    'UPDATE citation_audit_passes SET audit_owner = ?, audit_until = ? WHERE token_hash = ? AND result_json IS NULL AND (audit_until IS NULL OR audit_until < ?)'
  ).bind(lease, started + 45_000, digest, started).run();
  if (!reserved.meta.changes) throw fail('AUDIT_IN_PROGRESS', 409);

  try {
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(35_000)]);
    const result = await manifest(input, env, signal);
    if (signal.aborted) throw fail('OPENALEX_UNAVAILABLE', 503);
    const completed = await db.prepare(
      'UPDATE citation_audit_passes SET input_hash = ?, result_json = ?, audit_owner = NULL, audit_until = NULL WHERE token_hash = ? AND audit_owner = ?'
    ).bind(inputHash, JSON.stringify(result), digest, lease).run();
    if (!completed.meta.changes) throw fail('AUDIT_IN_PROGRESS', 409);
    return response({ok:true, manifest:result});
  } finally {
    await db.prepare('UPDATE citation_audit_passes SET audit_owner = NULL, audit_until = NULL WHERE token_hash = ? AND audit_owner = ?')
      .bind(digest, lease).run();
  }
}

export async function handleCitationAudit(request, env, route) {
  try {
    if (route === '/api/citation-audit' && request.method === 'GET') {
      const ready = isReady(env);
      if (ready) await env.KATA_CITATION_DB.prepare('SELECT claimed_at FROM citation_audit_passes LIMIT 1').first();
      return response({ok:true, mode:ready ? env.DODO_MODE : null, ready,
        productId:ready ? env.DODO_PRODUCT_ID : null, publicKey:signingKeys(env)?.publicKey ?? null});
    }
    if (request.method !== 'POST') return response({ok:false,error:'METHOD_NOT_ALLOWED'}, 405, {
      Allow:route === '/api/citation-audit' ? 'GET, POST' : 'POST'
    });
    if (!isReady(env)) throw fail('AUDIT_UNAVAILABLE', 503);
    if (route === '/api/webhook/billing') return await webhook(request, env);
    if (request.headers.get('origin') !== new URL(request.url).origin) throw fail('ORIGIN_REQUIRED', 403);
    const body = parseJson(await rawBody(request, 100_000));
    const db = env.KATA_CITATION_DB.withSession('first-primary');
    if (body.action === 'claim') return await claim(env, db, body);
    if (body.action === 'access') {
      const digest = bearerHash(request, env);
      const pass = await db.prepare('SELECT 1 FROM citation_audit_passes WHERE token_hash = ?').bind(digest).first();
      if (!pass) throw fail('INVALID_TOKEN', 401);
      return response({ok:true});
    }
    if (body.action === 'audit') return await audit(request, env, db, body);
    throw fail('INVALID_ACTION', 400);
  } catch (error) {
    return response({ok:false,error:error.status ? error.message : 'AUDIT_UNAVAILABLE'}, error.status ?? 503);
  }
}
