import { randomBytes, scryptSync } from 'node:crypto';
import { writeFileSync } from 'node:fs';

// One-time setup. Only a salted verifier is stored on disk.
const password = randomBytes(18).toString('base64url');
const salt = randomBytes(16).toString('hex');
const key = scryptSync(password, salt, 64).toString('hex');
try {
  writeFileSync(new URL('./.env', import.meta.url), 'ADMIN_HASH=' + salt + ':' + key + '\n', {
    flag: 'wx',
    mode: 0o600,
  });
  console.log('Admin password (shown once, save it privately):', password);
  console.log('Run npm start and open /admin to sign in.');
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.error('Found an existing .env. Left it unchanged. For a password reset see README.md.');
  process.exitCode = 1;
}
