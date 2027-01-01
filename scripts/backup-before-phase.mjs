import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const DB_FILES = ['agina-pos.db', 'agina-pos.db-wal', 'agina-pos.db-shm'];

/**
 * Resolve the default Electron userData directory for agina-pos.
 */
export function resolveDefaultDbDir() {
  if (process.env.AGINA_DB_DIR) {
    return process.env.AGINA_DB_DIR;
  }
  if (process.env.AGINA_USER_DATA) {
    return process.env.AGINA_USER_DATA;
  }
  const appData =
    process.env.APPDATA ||
    (process.platform === 'darwin'
      ? path.join(os.homedir(), 'Library', 'Application Support')
      : path.join(os.homedir(), '.config'));
  return path.join(appData, 'agina-pos');
}

function normalizePhaseLabel(phase) {
  const raw = String(phase ?? '').trim();
  if (!raw) {
    throw new Error('مطلوب رقم المرحلة (مثال: 00 أو 01)');
  }
  return raw.replace(/^pre-phase-/i, '').replace(/^phase-/i, '');
}

function formatTimestamp(date = new Date()) {
  return date.toISOString().replace(/[:.]/g, '-');
}

/**
 * Copy agina-pos.db, agina-pos.db-wal, and agina-pos.db-shm into
 * backups/pre-phase-<phase>-<timestamp>/ and verify all 3 files exist.
 */
export function backupBeforePhase({
  phase,
  dbDir = resolveDefaultDbDir(),
  backupsDir = path.resolve(process.cwd(), 'backups'),
  timestamp = formatTimestamp(),
} = {}) {
  const phaseLabel = normalizePhaseLabel(phase);

  if (!fs.existsSync(dbDir)) {
    throw new Error(`مجلد قاعدة البيانات غير موجود: ${dbDir}`);
  }

  for (const file of DB_FILES) {
    const src = path.join(dbDir, file);
    if (!fs.existsSync(src)) {
      throw new Error(`ملف قاعدة البيانات ناقص قبل النسخ: ${src}`);
    }
  }

  const targetDir = path.join(backupsDir, `pre-phase-${phaseLabel}-${timestamp}`);
  fs.mkdirSync(targetDir, { recursive: true });

  const copied = [];
  for (const file of DB_FILES) {
    const src = path.join(dbDir, file);
    const dest = path.join(targetDir, file);
    fs.copyFileSync(src, dest);
    if (!fs.existsSync(dest)) {
      throw new Error(`فشل التحقق من وجود الملف بعد النسخ: ${dest}`);
    }
    copied.push(dest);
  }

  return { targetDir, files: copied };
}

const isCli =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isCli) {
  const phaseArg = process.argv[2];
  try {
    const result = backupBeforePhase({ phase: phaseArg });
    console.log(`تم أخذ نسخة احتياطية بنجاح في: ${result.targetDir}`);
    for (const file of result.files) {
      console.log(` - ${file}`);
    }
  } catch (err) {
    console.error(`فشل النسخ الاحتياطي قبل المرحلة: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
