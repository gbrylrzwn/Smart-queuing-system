/**
 * מעלה עמודות חדשות ל-PostgreSQL בלי למחוק נתונים.
 * רץ ב-build וב-start של Render. בלי DATABASE_URL (בדיקת טיפוסים מקומית) מדלג.
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const serverRoot = path.join(__dirname, '..');

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const text = fs.readFileSync(filePath, 'utf8');
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    if (process.env[key]) continue;
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

loadEnvFile(path.join(serverRoot, '.env'));

if (!process.env.DATABASE_URL) {
  console.log('[db] DATABASE_URL is not set. Skipping prisma db push.');
  process.exit(0);
}

const result = spawnSync('npx', ['prisma', 'db', 'push'], {
  stdio: 'inherit',
  cwd: serverRoot,
  shell: true,
  env: process.env,
});

if (result.status !== 0) {
  console.error('[db] prisma db push failed.');
  process.exit(result.status || 1);
}
