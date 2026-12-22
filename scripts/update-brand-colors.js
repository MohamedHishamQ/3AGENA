const fs = require('fs');
const path = require('path');

const replacements = [
  { from: /#F5B818/gi, to: '#FFC20E' },
  { from: /#7B1520/gi, to: '#B21F24' },
  { from: /#5C2D0E/gi, to: '#71330F' },
  { from: /#FFF6D6/gi, to: '#FFF4D8' },
];

function walkDir(dir, fileList = []) {
  const files = fs.readdirSync(dir);
  for (const file of files) {
    if (file === 'node_modules' || file === '.git' || file === 'dist' || file === 'dist-electron') continue;
    const filePath = path.join(dir, file);
    const stat = fs.statSync(filePath);
    if (stat.isDirectory()) {
      walkDir(filePath, fileList);
    } else if (/\.(ts|tsx|js|jsx|html|css|sql|json|md)$/i.test(file)) {
      fileList.push(filePath);
    }
  }
  return fileList;
}

const targetDirs = [
  path.join(__dirname, '..', 'src'),
  path.join(__dirname, '..', 'electron'),
  path.join(__dirname, '..', 'index.html'),
  path.join(__dirname, '..', 'ASSUMPTIONS.md'),
  path.join(__dirname, '..', 'README.md'),
];

let totalModified = 0;

for (const target of targetDirs) {
  if (fs.existsSync(target)) {
    const stat = fs.statSync(target);
    const files = stat.isDirectory() ? walkDir(target) : [target];
    for (const file of files) {
      let content = fs.readFileSync(file, 'utf8');
      let changed = false;
      for (const { from, to } of replacements) {
        if (from.test(content)) {
          content = content.replace(from, to);
          changed = true;
        }
      }
      if (changed) {
        fs.writeFileSync(file, content, 'utf8');
        console.log(`Updated colors in: ${path.relative(path.join(__dirname, '..'), file)}`);
        totalModified++;
      }
    }
  }
}

console.log(`Completed brand color updates in ${totalModified} files.`);
