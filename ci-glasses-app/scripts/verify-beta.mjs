import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const owner = process.env.G2_OWNER_ORIGIN;
assert.ok(
  owner && new URL(owner).origin === owner && /^https:\/\/[\w-]+\.[\w-]+\.ts\.net:\d+$/.test(owner),
  'An exact owner-only network origin is required',
);
const manifest = JSON.parse(readFileSync('beta/app.json', 'utf8'));
assert.equal(manifest.package_id, 'com.companionintelligence.cibeta');
assert.equal(manifest.name, 'CI Companion Beta');
assert.equal(manifest.entrypoint, 'index.html');
assert.deepEqual(manifest.permissions.map((p) => p.name).sort(), [
  'g2-microphone',
  'network',
  'phone-microphone',
]);
assert.deepEqual(manifest.permissions.find((p) => p.name === 'network').whitelist, [owner]);

const files = readdirSync('beta/dist', { recursive: true, withFileTypes: true }).filter((file) =>
  file.isFile(),
);
for (const required of ['index.html', 'icon.png', 'Manrope.txt', 'SDK.txt']) {
  assert(
    files.some((file) => file.name === required),
    'Missing ' + required,
  );
}
let hasApi = false;
for (const file of files) {
  assert(/\.(?:js|html|css|png|woff2|txt)$/.test(file.name), 'Unexpected file ' + file.name);
  if (!/\.(?:js|html|css)$/.test(file.name)) continue;
  const data = readFileSync(join(file.parentPath, file.name), 'utf8');
  // A fixed error keeps private hostnames and credentials out of failed check logs.
  assert(
    !/\.ciglasses\b|ci0\.pw|companionintel\.com|\/api\/auth|hub\.ci\.computer|__BRIDGE__|__OWNER__|[?&]access_token=|-----BEGIN \w+ PRIVATE KEY|Bearer [a-zA-Z0-9_.-]{20,}/i.test(
      data,
    ),
    'Release identifier, fixture, auth material or unresolved build variable in beta',
  );
  for (const url of data.matchAll(/https?:\/\/[a-zA-Z0-9_.:/-]+/g)) {
    assert(new URL(url[0]).origin === owner, 'Unexpected service in beta');
  }
  if (file.name.endsWith('.js') && data.includes(owner + '/beta/v1')) hasApi = true;
  if (file.name === 'index.html') {
    assert(data.includes('connect-src ipc://localhost ' + owner + ';'), 'Incorrect content policy');
    assert(!/(?:src|href)=["'](?:https?:)?\/\//.test(data), 'External resource in beta HTML');
  }
}
assert(hasApi, 'No live beta API');
console.log('Verified separate beta identity, local assets and single private origin.');
