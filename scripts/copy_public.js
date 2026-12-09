import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const publicDir = path.join(rootDir, 'public');
const distDir = path.join(rootDir, 'dist');

if (!fs.existsSync(distDir)) {
  fs.mkdirSync(distDir, { recursive: true });
}

if (fs.existsSync(publicDir)) {
  try {
    fs.cpSync(publicDir, distDir, { recursive: true, force: true });
    console.log('Successfully synced public directory to dist/.');
  } catch (cpErr) {
    const files = fs.readdirSync(publicDir);
    for (const file of files) {
      const src = path.join(publicDir, file);
      const dest = path.join(distDir, file);
      try {
        const stat = fs.lstatSync(src);
        if (stat.isDirectory()) {
          fs.cpSync(src, dest, { recursive: true, force: true });
          console.log(`Copied directory ${file}/ to dist/ successfully.`);
        } else if (stat.isFile()) {
          fs.copyFileSync(src, dest);
          console.log(`Copied ${file} to dist/ successfully.`);
        }
      } catch (err) {
        console.warn(`Guarded warning copying ${file}: ${err.message}`);
      }
    }
  }
}

// Stamp synchronized content-hashed ServiceWorker cache version across dist/sw.js and dist/index.html
const distSwPath = path.join(distDir, 'sw.js');
const distHtmlPath = path.join(distDir, 'index.html');
if (fs.existsSync(distSwPath) && fs.existsSync(distHtmlPath)) {
  const swText = fs.readFileSync(distSwPath, 'utf8');
  const htmlText = fs.readFileSync(distHtmlPath, 'utf8');
  const buildHash = crypto
    .createHash('sha256')
    .update(htmlText)
    .update(swText)
    .digest('hex')
    .slice(0, 10);
  const buildDate = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const autoCacheVersion = `khalid-erp-pwa-build-${buildDate}-${buildHash}`;

  const nextSw = swText.replace(
    /const CACHE_NAME\s*=\s*['"][^'"]+['"];/,
    `const CACHE_NAME = '${autoCacheVersion}';`
  );
  const nextHtml = htmlText
    .replace(
      /var CURRENT_SW_CACHE\s*=\s*['"][^'"]+['"];/,
      `var CURRENT_SW_CACHE = '${autoCacheVersion}';`
    )
    .replace(
      /\[PWA\] ServiceWorker [^\s]+ registered successfully:/,
      `[PWA] ServiceWorker ${buildDate}-${buildHash} registered successfully:`
    );

  fs.writeFileSync(distSwPath, nextSw, 'utf8');
  fs.writeFileSync(distHtmlPath, nextHtml, 'utf8');
  console.log(`[BuildCache] Synchronized SW cache version: ${autoCacheVersion}`);
}
