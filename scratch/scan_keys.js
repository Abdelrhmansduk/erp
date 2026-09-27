const fs = require('fs');
const path = require('path');

function walk(dir) {
  let results = [];
  const list = fs.readdirSync(dir);
  list.forEach(file => {
    const p = path.join(dir, file);
    const stat = fs.statSync(p);
    if (stat && stat.isDirectory()) results = results.concat(walk(p));
    else if (file.endsWith('.ts') || file.endsWith('.tsx')) results.push(p);
  });
  return results;
}

const files = walk('src');
const keys = new Set();
const regex = /\bt\(\s*['"]([^'"]+)['"]/g;

files.forEach(f => {
  const content = fs.readFileSync(f, 'utf8');
  let m;
  while ((m = regex.exec(content)) !== null) {
    keys.add(m[1]);
  }
});

console.log('Total unique keys used in t():', keys.size);
console.log(JSON.stringify(Array.from(keys).sort(), null, 2));
