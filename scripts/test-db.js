const cp = require('child_process');
const electronPath = require('electron');

console.log('Testing better-sqlite3 with electron:', electronPath);

const testCode = `
try {
  const Database = require('better-sqlite3');
  const db = new Database(':memory:');
  const row = db.prepare('SELECT 42 as answer').get();
  console.log('SQLITE_TEST_RESULT:', JSON.stringify(row));
  process.exit(0);
} catch (err) {
  console.error('SQLITE_TEST_ERROR:', err.message);
  process.exit(1);
}
`;

const res = cp.spawnSync(electronPath, ['-e', testCode], {
  encoding: 'utf-8',
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
});

console.log('OUTPUT:', res.stdout || '(no stdout)');
console.log('ERRORS:', res.stderr || '(no stderr)');
console.log('EXIT CODE:', res.status);
