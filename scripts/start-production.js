const { spawnSync } = require('node:child_process');
const path = require('node:path');

const verification = spawnSync(process.execPath, [path.join(__dirname, 'verify-production.js')], {
    cwd: path.join(__dirname, '..'),
    stdio: 'inherit'
});

if (verification.error) throw verification.error;
if (verification.status !== 0) process.exit(verification.status || 1);

require('../server');
