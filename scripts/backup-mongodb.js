const { spawnSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

require('dotenv').config();

const uri = process.env.MONGODB_URI;
if (!uri) {
    console.error('MONGODB_URI is required.');
    process.exit(1);
}

const backupRoot = path.resolve(process.env.BACKUP_DIR || path.join(process.cwd(), 'backups'));
fs.mkdirSync(backupRoot, { recursive: true });
const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
const destination = path.join(backupRoot, `messmate-${timestamp}`);

const result = spawnSync('mongodump', ['--uri', uri, '--gzip', '--archive=' + destination + '.archive'], {
    stdio: 'inherit'
});

if (result.error) {
    console.error('mongodump is not installed or not available in PATH.');
    process.exit(1);
}
if (result.status !== 0) process.exit(result.status || 1);
console.log(`Backup created: ${destination}.archive`);
