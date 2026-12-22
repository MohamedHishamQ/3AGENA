const fs = require('fs');
const path = require('path');

const src = path.join(__dirname, '../electron/db/migrations');
const dest = path.join(__dirname, '../dist-electron/db/migrations');

if (fs.existsSync(src)) {
  fs.mkdirSync(dest, { recursive: true });
  const files = fs.readdirSync(src);
  for (const file of files) {
    fs.copyFileSync(path.join(src, file), path.join(dest, file));
  }
  console.log(`Copied ${files.length} migration file(s) to ${dest}`);
}
