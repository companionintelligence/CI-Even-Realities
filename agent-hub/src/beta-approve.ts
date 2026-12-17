import { renameSync, writeFileSync } from 'node:fs';
import { APPROVAL_FILE } from './beta/pairing.ts';

if (process.env.G2_BETA_ENABLED !== 'true' || process.env.G2_BETA_AUTH !== 'device') process.exit(1);
let input = '';
for await (const chunk of process.stdin) {
  input += chunk;
  if (input.length > 10) process.exit(1);
}
if (!/^\d{8}\r?\n?$/.test(input)) process.exit(1);
const temporary = APPROVAL_FILE + '.' + process.pid;
writeFileSync(temporary, input.trim(), { flag: 'wx', mode: 0o600 });
renameSync(temporary, APPROVAL_FILE);
