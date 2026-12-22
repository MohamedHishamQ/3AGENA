const cp = require('child_process');
const electronPath = require('electron');

const testCode = `
const path = require('path');
const os = require('os');
const fs = require('fs');
const { initDatabase, getDb, closeDatabase } = require('./dist-electron/db/connection');
const { runMigrations } = require('./dist-electron/db/migrations');
const { SettingsService } = require('./dist-electron/services/settings.service');

const tmpDb = path.join(os.tmpdir(), 'test-agina-' + Date.now() + '.db');
console.log('Testing DB at:', tmpDb);

try {
  initDatabase(tmpDb);
  runMigrations();
  
  const db = getDb();
  const tables = db.prepare("SELECT count(*) as count FROM sqlite_master WHERE type='table'").get();
  console.log('TABLES_COUNT:', tables.count);

  const migrations = db.prepare("SELECT * FROM migrations").all();
  console.log('MIGRATIONS:', JSON.stringify(migrations));

  const settingsService = new SettingsService();
  const allSettings = settingsService.getAll();
  console.log('RESTAURANT_NAME:', allSettings.restaurant_name);
  console.log('CURRENCY:', allSettings.currency_code);

  closeDatabase();
  fs.unlinkSync(tmpDb);
  console.log('MIGRATION_TEST_SUCCESS');
  process.exit(0);
} catch (err) {
  console.error('MIGRATION_TEST_FAIL:', err.stack);
  process.exit(1);
}
`;

const res = cp.spawnSync(electronPath, ['-e', testCode], {
  encoding: 'utf-8',
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
});

console.log('STDOUT:\n', res.stdout);
console.log('STDERR:\n', res.stderr);
console.log('EXIT CODE:', res.status);
