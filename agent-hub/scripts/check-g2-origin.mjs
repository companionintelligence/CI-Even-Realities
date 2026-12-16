#!/usr/bin/env node
/**
 * Check the HTTPS boundary a packaged Even G2 app would call.
 * This is a host-side preflight, not a substitute for a phone/G2 beta run.
 * The Portal access token is read from a mode-0600 file and never printed.
 */

import { readFile, stat } from 'node:fs/promises';

const timeoutMs = 5_000;
const originInput = process.env['G2_AGENT_ORIGIN']?.trim();
const tokenFile = process.env['G2_PORTAL_TOKEN_FILE']?.trim();
const webviewOrigin = process.env['G2_WEBVIEW_ORIGIN']?.trim();

function fail(message) {
  throw new Error(message);
}

function parseOrigin(value) {
  if (!value) fail('Set G2_AGENT_ORIGIN to the exact HTTPS origin the package will whitelist.');
  let url;
  try {
    url = new URL(value);
  } catch {
    fail('G2_AGENT_ORIGIN is not a valid URL.');
  }
  if (
    url.protocol !== 'https:' || !url.hostname || url.username || url.password ||
    url.pathname !== '/' || url.search || url.hash || url.origin !== value.replace(/\/$/, '')
  ) {
    fail('G2_AGENT_ORIGIN must be one HTTPS origin with no path, query, credentials, or fragment.');
  }
  return url.origin;
}

function parseWebviewOrigin(value) {
  if (!value) fail('Set G2_WEBVIEW_ORIGIN to the exact Origin header observed in the phone WebView.');
  if (value === 'null') return value;
  if (!/^[a-z][a-z0-9+.-]*:\/\/[^\s/?#]+$/i.test(value) || /[\r\n]/.test(value)) {
    fail('G2_WEBVIEW_ORIGIN must be the exact Origin header observed in the phone WebView.');
  }
  return value;
}

async function request(url, init = {}) {
  try {
    // Never forward the owner bearer to a redirected host. An anonymous
    // request may receive the Hub login redirect rather than a JSON 401.
    return await fetch(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    fail('The HTTPS origin is unreachable with a valid TLS certificate from this host.');
  }
}

function expectStatus(label, response, expected) {
  if (response.status !== expected) fail(`${label}: expected HTTP ${expected}, got ${response.status}.`);
}

function expectDenied(label, response) {
  if (response.status === 401 || response.status === 403) return;
  if (response.status >= 300 && response.status < 400 && response.headers.has('location')) return;
  if (response.status >= 500) fail(`${label}: origin or upstream unavailable (HTTP ${response.status}).`);
  fail(`${label}: anonymous request was not denied (HTTP ${response.status}).`);
}

function expectCors(label, response, origin, method) {
  const allowed = response.headers.get('access-control-allow-origin');
  const headers = response.headers.get('access-control-allow-headers') ?? '';
  const methods = response.headers.get('access-control-allow-methods') ?? '';
  if (
    allowed !== origin ||
    !/\bauthorization\b/i.test(headers) ||
    !/\bcontent-type\b/i.test(headers) ||
    !methods.split(',').some((entry) => entry.trim().toUpperCase() === method)
  ) {
    fail(`${label}: CORS does not allow the WebView origin, method, and bearer headers.`);
  }
}

async function portalToken() {
  if (!tokenFile) fail('Set G2_PORTAL_TOKEN_FILE to a private file containing an owner ci-even access token.');
  let info;
  try {
    info = await stat(tokenFile);
  } catch {
    fail('G2_PORTAL_TOKEN_FILE cannot be read.');
  }
  if (!info.isFile() || (info.mode & 0o077) !== 0) {
    fail('G2_PORTAL_TOKEN_FILE must be a regular file readable only by its owner (mode 0600).');
  }
  const token = (await readFile(tokenFile, 'utf8')).trim();
  if (!token || /\s/.test(token)) fail('G2_PORTAL_TOKEN_FILE does not contain one bearer token.');
  return token;
}

async function main() {
  const origin = parseOrigin(originInput);
  const expectedOrigin = parseWebviewOrigin(webviewOrigin);
  expectDenied('anonymous /healthz', await request(`${origin}/healthz`, {
    headers: { Origin: expectedOrigin },
  }));
  const token = await portalToken();
  const health = await request(`${origin}/healthz`, {
    headers: { Authorization: `Bearer ${token}`, Origin: expectedOrigin },
  });
  expectStatus('healthz', health, 200);
  if (health.headers.get('access-control-allow-origin') !== expectedOrigin) {
    fail('Authenticated health response does not allow the tested WebView origin.');
  }
  let healthBody;
  try { healthBody = await health.json(); } catch { fail('healthz did not return JSON.'); }
  if (healthBody?.service !== 'ci-glasses-agent-hub') fail('The origin is not the Companion Agent Hub.');
  console.log('HTTPS Agent Hub origin and service marker: OK');

  const guarded = [
    ['/v1/capabilities', { method: 'GET' }],
    ['/v1/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }],
    ['/v1/audio/transcriptions', { method: 'POST', body: new FormData() }],
  ];
  for (const [path, init] of guarded) {
    expectDenied(`anonymous ${path}`, await request(`${origin}${path}`, init));
  }
  console.log('Anonymous chat, speech, and capability access: denied');

  for (const [path, method] of [
    ['/healthz', 'GET'],
    ['/v1/capabilities', 'GET'],
    ['/v1/chat/completions', 'POST'],
    ['/v1/audio/transcriptions', 'POST'],
  ]) {
    const preflight = await request(`${origin}${path}`, {
      method: 'OPTIONS',
      headers: {
        Origin: expectedOrigin,
        'Access-Control-Request-Method': method,
        'Access-Control-Request-Headers': 'Authorization, Content-Type',
      },
    });
    expectStatus(`CORS preflight ${path}`, preflight, 204);
    expectCors(`CORS preflight ${path}`, preflight, expectedOrigin, method);
  }
  console.log('Health, capability, chat, and speech CORS preflights: OK');

  const capabilities = await request(`${origin}/v1/capabilities`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Origin: expectedOrigin,
    },
  });
  expectStatus('owner capabilities', capabilities, 200);
  if (capabilities.headers.get('access-control-allow-origin') !== expectedOrigin) {
    fail('Owner capabilities response does not allow the tested WebView origin.');
  }
  let body;
  try { body = await capabilities.json(); } catch { fail('Owner capabilities did not return JSON.'); }
  if (
    body?.service !== 'ci-glasses-agent-hub' || body?.auth !== 'portal' ||
    body?.version !== 1 || !Array.isArray(body?.kinds) || body.kinds.length === 0 ||
    typeof body?.defaultRoute !== 'string' || !body.kinds.includes(body.defaultRoute)
  ) {
    fail('The owner token has no usable Portal-authenticated Agent Hub route.');
  }
  if (body?.features?.transcription !== true) fail('Agent Hub has no configured speech transcription upstream.');
  if (process.env['G2_REQUIRE_MEMORY'] === 'true' && body?.features?.memoryAugmentation !== true) {
    fail('Agent Hub has no owner-authorized Memory augmentation.');
  }
  console.log('Owner Portal route and configured transcription: OK');
  console.log('Host preflight passed. Verify the same origin in the packaged phone app and on G2.');
}

main().catch((error) => {
  console.error(`G2 origin preflight failed: ${error instanceof Error ? error.message : 'unknown error'}`);
  process.exitCode = 1;
});
