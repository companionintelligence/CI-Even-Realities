import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const PORTAL_ORIGIN = 'https://hub.ci.computer';

export function checkNetworkAllowlist(manifest, requireBridge = false) {
  const network = manifest.permissions?.find((permission) => permission.name === 'network');
  const whitelist = network?.whitelist;
  const errors = [];
  if (!Array.isArray(whitelist) || whitelist.length === 0) {
    return ['Network permission needs a non-empty whitelist of full HTTPS origins.'];
  }

  for (const entry of whitelist) {
    if (typeof entry !== 'string' || !entry.startsWith('https://')) {
      errors.push(`Invalid network origin ${JSON.stringify(entry)}: use a full HTTPS origin.`);
      continue;
    }
    try {
      const url = new URL(entry);
      if (url.origin !== entry || url.hostname.includes('*') || url.username || url.password) {
        errors.push(`Invalid network origin ${JSON.stringify(entry)}: paths, credentials, and wildcards are unsupported.`);
      }
    } catch {
      errors.push(`Invalid network origin ${JSON.stringify(entry)}.`);
    }
  }

  if (new Set(whitelist).size !== whitelist.length) {
    errors.push('Duplicate network origins are not allowed.');
  }
  if (!whitelist.includes(PORTAL_ORIGIN)) {
    errors.push(`The CI-Portal sign-in origin ${PORTAL_ORIGIN} is missing.`);
  }
  if (requireBridge && !whitelist.some((origin) => origin !== PORTAL_ORIGIN)) {
    errors.push('Release packaging requires a second full HTTPS origin in app.json for Agent Hub. This check does not verify its service, ownership, or phone reachability.');
  }
  return errors;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const manifest = JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8'));
  const errors = checkNetworkAllowlist(manifest, process.argv.includes('--require-bridge'));
  if (errors.length > 0) {
    for (const error of errors) console.error(error);
    process.exitCode = 1;
  } else {
    console.log('Network allowlist uses full HTTPS origins.');
  }
}
