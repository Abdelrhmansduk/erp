#!/usr/bin/env node
/**
 * Generates the 24 studio product visuals (`public/hospitality/catalog/*.svg`, 800x600 4:3)
 * and copies the 6 official subsidiary logos into `public/hospitality/logos/` so both
 * `kas-erp.com` and `cafe.kas-erp.com` serve crisp, zero-latency hospitality visuals.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const CATALOG_DIR = path.join(ROOT, 'public', 'hospitality', 'catalog');
const LOGOS_DIR = path.join(ROOT, 'public', 'hospitality', 'logos');

fs.mkdirSync(CATALOG_DIR, { recursive: true });
fs.mkdirSync(LOGOS_DIR, { recursive: true });

const LOGO_FILES = [
  'group-logo.png',
  'saf.png',
  'yaq.png',
  'top.png',
  'khalid-alsulaim-trading-group.png',
  'dar.png',
];

for (const file of LOGO_FILES) {
  const src = path.join(ROOT, 'public', 'logos', file);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(LOGOS_DIR, file));
  }
}

const wrapStudio = (bg1, bg2, content) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600" width="800" height="600">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${bg1}"/>
      <stop offset="100%" stop-color="${bg2}"/>
    </linearGradient>
    <radialGradient id="pedestal" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#000000" stop-opacity="0.10"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="800" height="600" fill="url(#bg)"/>
  <ellipse cx="400" cy="488" rx="195" ry="26" fill="url(#pedestal)"/>
  ${content}
</svg>`;

const steam = (x = 400, y = 175) => `
  <g fill="none" stroke="#141414" stroke-opacity="0.16" stroke-width="5" stroke-linecap="round">
    <path d="M${x - 36} ${y} C${x - 50} ${y - 28}, ${x - 22} ${y - 46}, ${x - 36} ${y - 74}"/>
    <path d="M${x} ${y - 10} C${x - 14} ${y - 38}, ${x + 14} ${y - 56}, ${x} ${y - 84}"/>
    <path d="M${x + 36} ${y} C${x + 22} ${y - 28}, ${x + 50} ${y - 46}, ${x + 36} ${y - 74}"/>
  </g>`;

const hotCup = ({ liquid = '#4b2e1e', foam = '#e9dcc9', art = true, tall = false, glass = false }) => {
  const topY = tall ? 210 : 245;
  const h = tall ? 235 : 195;
  const w = tall ? 180 : 210;
  const x = 400 - w / 2;
  return `
    ${steam(400, topY - 18)}
    <ellipse cx="400" cy="468" rx="${w * 0.72}" ry="20" fill="#ffffff" stroke="#d8d8d8" stroke-width="4"/>
    <path d="M${x + w - 8} ${topY + 42} C${x + w + 58} ${topY + 42}, ${x + w + 58} ${topY + 132}, ${x + w - 18} ${topY + 132}" fill="none" stroke="${glass ? '#d4dce2' : '#ffffff'}" stroke-width="18" stroke-linecap="round"/>
    <path d="M${x + w - 8} ${topY + 42} C${x + w + 58} ${topY + 42}, ${x + w + 58} ${topY + 132}, ${x + w - 18} ${topY + 132}" fill="none" stroke="#d0d0d0" stroke-width="3" stroke-linecap="round"/>
    <path d="M${x} ${topY} L${x + 22} ${topY + h} C${x + 26} ${topY + h + 22}, ${x + w - 26} ${topY + h + 22}, ${x + w - 22} ${topY + h} L${x + w} ${topY} Z" fill="${glass ? '#f7fafc' : '#ffffff'}" stroke="#d4d4d4" stroke-width="4"/>
    ${glass ? `<path d="M${x + 14} ${topY + 26} L${x + 30} ${topY + h - 10} C${x + 34} ${topY + h + 6}, ${x + w - 34} ${topY + h + 6}, ${x + w - 30} ${topY + h - 10} L${x + w - 14} ${topY + 26} Z" fill="${liquid}"/>` : ''}
    <ellipse cx="400" cy="${topY}" rx="${w / 2}" ry="26" fill="#ffffff" stroke="#d4d4d4" stroke-width="4"/>
    <ellipse cx="400" cy="${topY}" rx="${w / 2 - 12}" ry="20" fill="${foam || liquid}"/>
    ${art ? `<path d="M380 ${topY - 2} C392 ${topY - 14}, 408 ${topY - 14}, 420 ${topY - 2} C408 ${topY + 10}, 392 ${topY + 10}, 380 ${topY - 2} Z" fill="#ffffff" fill-opacity="0.78"/>` : ''}
  `;
};

const icedGlass = ({ topColor = '#6b4226', bottomColor = '#f2e8dc', straw = '#141414', cubes = true }) => `
  <line x1="432" y1="120" x2="392" y2="435" stroke="${straw}" stroke-width="11" stroke-linecap="round"/>
  <defs>
    <linearGradient id="iced" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${topColor}"/>
      <stop offset="58%" stop-color="${topColor}"/>
      <stop offset="100%" stop-color="${bottomColor}"/>
    </linearGradient>
  </defs>
  <path d="M304 185 L324 456 C326 472, 474 472, 476 456 L496 185 Z" fill="#ffffff" fill-opacity="0.88" stroke="#cfd6dc" stroke-width="4"/>
  <path d="M314 212 L331 446 C333 458, 467 458, 469 446 L486 212 Z" fill="url(#iced)"/>
  ${
    cubes
      ? `<g fill="#ffffff" fill-opacity="0.58" stroke="#ffffff" stroke-opacity="0.85" stroke-width="2">
          <rect x="342" y="232" width="44" height="42" rx="10" transform="rotate(-10 364 253)"/>
          <rect x="404" y="244" width="46" height="44" rx="10" transform="rotate(12 427 266)"/>
          <rect x="366" y="288" width="46" height="42" rx="10" transform="rotate(6 389 309)"/>
        </g>`
      : ''
  }
  <ellipse cx="400" cy="185" rx="96" ry="18" fill="#ffffff" fill-opacity="0.7" stroke="#cfd6dc" stroke-width="4"/>
`;

const ITEMS = {
  'saudi-coffee-dallah.svg': wrapStudio('#f7f5f0', '#ece7dc', `
    ${steam(355, 160)}
    <!-- Traditional Saudi Dallah + Finjan -->
    <path d="M325 220 C315 295, 292 355, 300 428 C306 462, 414 462, 420 428 C428 355, 405 295, 395 220 Z" fill="#c9a44c" stroke="#8c6d23" stroke-width="4"/>
    <path d="M332 175 L388 175 L396 220 L324 220 Z" fill="#d9b760" stroke="#8c6d23" stroke-width="4"/>
    <path d="M360 132 L344 175 L376 175 Z" fill="#c9a44c" stroke="#8c6d23" stroke-width="4"/>
    <circle cx="360" cy="126" r="8" fill="#8c6d23"/>
    <!-- Curved Beak Spout -->
    <path d="M320 250 C258 242, 236 196, 224 176 C244 218, 268 278, 314 294 Z" fill="#d9b760" stroke="#8c6d23" stroke-width="4" stroke-linejoin="round"/>
    <!-- Handle -->
    <path d="M398 232 C454 236, 456 346, 412 362" fill="none" stroke="#8c6d23" stroke-width="12" stroke-linecap="round"/>
    <!-- Finjan Cup -->
    <path d="M466 392 L476 452 C480 466, 540 466, 544 452 L554 392 Z" fill="#ffffff" stroke="#cccccc" stroke-width="4"/>
    <ellipse cx="510" cy="392" rx="44" ry="10" fill="#d4a84f" stroke="#cccccc" stroke-width="3"/>
    <path d="M474 416 L546 416" stroke="#c9a44c" stroke-width="5"/>
  `),
  'espresso-single.svg': wrapStudio('#f6f6f6', '#ebebeb', hotCup({ liquid: '#2c1810', foam: '#b57c4a', art: false, tall: false })),
  'americano-hot.svg': wrapStudio('#f6f6f6', '#eaeaea', hotCup({ liquid: '#23140d', foam: '#3b2216', art: false, tall: true })),
  'cappuccino-foam.svg': wrapStudio('#f7f5f2', '#ece8e1', hotCup({ liquid: '#5c3a24', foam: '#efe4d4', art: true, tall: false })),
  'caffe-latte-hot.svg': wrapStudio('#f7f5f2', '#ebe7e0', hotCup({ liquid: '#b98b63', foam: '#f3eadc', art: true, tall: true, glass: true })),
  'flat-white.svg': wrapStudio('#f6f5f3', '#eae7e2', hotCup({ liquid: '#6d452b', foam: '#eadbc8', art: true, tall: false })),
  'spanish-latte-hot.svg': wrapStudio('#f8f5ef', '#ede6d9', hotCup({ liquid: '#c79a6b', foam: '#f7efe2', art: true, tall: true, glass: true })),
  'v60-pour-over.svg': wrapStudio('#f6f6f6', '#eaeaea', `
    ${steam(400, 162)}
    <!-- Glass Server + Ceramic V60 Dripper -->
    <path d="M312 185 L488 185 L432 292 L368 292 Z" fill="#ffffff" stroke="#cfcfcf" stroke-width="4"/>
    <rect x="348" y="290" width="104" height="12" rx="6" fill="#141414"/>
    <path d="M336 304 L306 446 C304 466, 496 466, 494 446 L464 304 Z" fill="#f7fafc" fill-opacity="0.85" stroke="#cbd2d9" stroke-width="4"/>
    <path d="M316 368 L309 444 C308 458, 492 458, 491 444 L484 368 Z" fill="#4a1f12"/>
    <path d="M466 326 C518 332, 520 412, 486 422" fill="none" stroke="#141414" stroke-width="10" stroke-linecap="round"/>
  `),
  'iced-latte.svg': wrapStudio('#f5f7f8', '#e8ecef', icedGlass({ topColor: '#6f4528', bottomColor: '#f3eadf' })),
  'iced-spanish-latte.svg': wrapStudio('#f8f5ef', '#ebe4d6', icedGlass({ topColor: '#5a351d', bottomColor: '#f6ebd8' })),
  'iced-americano.svg': wrapStudio('#f4f6f7', '#e6eaed', icedGlass({ topColor: '#26150e', bottomColor: '#3d2217' })),
  'cold-brew.svg': wrapStudio('#f4f5f6', '#e5e7e9', icedGlass({ topColor: '#1f110b', bottomColor: '#4e2a18', straw: '#262626' })),
  'iced-matcha.svg': wrapStudio('#f3f7f2', '#e4ede2', icedGlass({ topColor: '#5f8d4e', bottomColor: '#f4f6ef' })),
  'red-tea-glass.svg': wrapStudio('#f8f4f1', '#ede5df', `
    ${steam(400, 185)}
    <!-- Istikana Tea Glass -->
    <ellipse cx="400" cy="466" rx="125" ry="16" fill="#ffffff" stroke="#d4d4d4" stroke-width="4"/>
    <path d="M336 225 C348 292, 352 332, 334 444 C338 458, 462 458, 466 444 C448 332, 452 292, 464 225 Z" fill="#fafcfd" stroke="#cfd6dc" stroke-width="4"/>
    <path d="M342 258 C351 308, 353 342, 339 440 C343 451, 457 451, 461 440 C447 342, 449 308, 458 258 Z" fill="#9e2a1b"/>
    <path d="M460 272 C502 276, 502 356, 456 364" fill="none" stroke="#cfd6dc" stroke-width="10" stroke-linecap="round"/>
  `),
  'mint-tea.svg': wrapStudio('#f3f7f3', '#e5ede5', `
    ${steam(400, 185)}
    <ellipse cx="400" cy="466" rx="125" ry="16" fill="#ffffff" stroke="#d4d4d4" stroke-width="4"/>
    <path d="M336 225 C348 292, 352 332, 334 444 C338 458, 462 458, 466 444 C448 332, 452 292, 464 225 Z" fill="#fafcfd" stroke="#cfd6dc" stroke-width="4"/>
    <path d="M342 258 C351 308, 353 342, 339 440 C343 451, 457 451, 461 440 C447 342, 449 308, 458 258 Z" fill="#b4591e"/>
    <!-- Fresh Mint Leaves -->
    <path d="M398 252 C382 214, 424 196, 438 226 C428 248, 408 256, 398 252 Z" fill="#2f855a"/>
    <path d="M392 256 C356 238, 362 204, 392 216 C404 228, 400 248, 392 256 Z" fill="#38a169"/>
  `),
  'karak-tea.svg': wrapStudio('#f8f4ee', '#ece3d5', hotCup({ liquid: '#c58b52', foam: '#e3b98a', art: false, tall: false, glass: true })),
  'green-tea.svg': wrapStudio('#f4f7f2', '#e7ede3', hotCup({ liquid: '#a7be68', foam: '#bccf82', art: false, tall: false, glass: true })),
  'ginger-herbal.svg': wrapStudio('#f9f6ee', '#eee8d6', hotCup({ liquid: '#d9a441', foam: '#e7be69', art: false, tall: false, glass: true })),
  'mineral-water.svg': wrapStudio('#f3f7fa', '#e5eef5', `
    <!-- Glass Bottle + Tumbler -->
    <rect x="334" y="138" width="40" height="24" rx="5" fill="#141414"/>
    <path d="M338 162 L338 206 L310 248 L310 456 C310 468, 398 468, 398 456 L398 248 L370 206 L370 162 Z" fill="#ffffff" stroke="#c5d4e0" stroke-width="4"/>
    <path d="M316 276 L316 450 C316 460, 392 460, 392 450 L392 276 Z" fill="#d9eefb"/>
    <rect x="320" y="318" width="68" height="62" rx="8" fill="#ffffff" stroke="#d0dce5" stroke-width="2"/>
    <path d="M432 320 L442 456 C444 466, 516 466, 518 456 L528 320 Z" fill="#ffffff" stroke="#c5d4e0" stroke-width="4"/>
    <path d="M439 362 L446 450 C448 458, 512 458, 514 450 L521 362 Z" fill="#d9eefb"/>
  `),
  'fresh-orange-juice.svg': wrapStudio('#fbf6ee', '#f2e7d5', icedGlass({ topColor: '#f59e0b', bottomColor: '#ea580c', cubes: true })),
  'lemon-mint-juice.svg': wrapStudio('#f3f8f2', '#e4efe2', icedGlass({ topColor: '#84cc16', bottomColor: '#4d7c0f', cubes: true })),
  'saudi-dates-tahini.svg': wrapStudio('#f8f5f0', '#ece5da', `
    <!-- Platter of Dates + Tahini Bowl -->
    <ellipse cx="400" cy="410" rx="230" ry="74" fill="#ffffff" stroke="#d6d3cd" stroke-width="5"/>
    <ellipse cx="400" cy="410" rx="195" ry="56" fill="#faf8f5" stroke="#e7e4de" stroke-width="3"/>
    <!-- Dates -->
    <ellipse cx="305" cy="396" rx="34" ry="20" transform="rotate(-14 305 396)" fill="#5c2d16"/>
    <ellipse cx="355" cy="378" rx="34" ry="20" transform="rotate(8 355 378)" fill="#6b341a"/>
    <ellipse cx="332" cy="424" rx="35" ry="20" transform="rotate(6 332 424)" fill="#4d2411"/>
    <ellipse cx="388" cy="426" rx="34" ry="20" transform="rotate(-10 388 426)" fill="#5c2d16"/>
    <ellipse cx="282" cy="422" rx="32" ry="19" transform="rotate(18 282 422)" fill="#6b341a"/>
    <!-- Tahini Dipping Bowl -->
    <ellipse cx="486" cy="402" rx="58" ry="32" fill="#ffffff" stroke="#d0ccc4" stroke-width="4"/>
    <ellipse cx="486" cy="402" rx="46" ry="23" fill="#e6cfa8"/>
  `),
  'mini-croissant-plate.svg': wrapStudio('#f8f5f0', '#ede6db', `
    <ellipse cx="400" cy="420" rx="225" ry="68" fill="#ffffff" stroke="#d8d4ce" stroke-width="5"/>
    <path d="M276 410 C292 338, 412 324, 468 386 C488 408, 466 436, 434 426 C394 412, 342 414, 304 432 C280 440, 268 426, 276 410 Z" fill="#d9913b" stroke="#9c621e" stroke-width="4"/>
    <path d="M332 350 C340 382, 340 398, 334 418 M384 346 C392 378, 392 396, 386 416 M432 358 C436 384, 434 402, 428 418" stroke="#9c621e" stroke-width="4" stroke-linecap="round" fill="none"/>
  `),
  'meeting-mini-sandwiches.svg': wrapStudio('#f6f6f4', '#eaeae5', `
    <ellipse cx="400" cy="424" rx="235" ry="68" fill="#ffffff" stroke="#d6d6d2" stroke-width="5"/>
    <!-- Club Sandwich Triangles -->
    <g stroke="#b8925a" stroke-width="4" stroke-linejoin="round">
      <polygon points="270,425 365,335 405,425" fill="#f3dfc1"/>
      <line x1="286" y1="410" x2="394" y2="410" stroke="#2f855a" stroke-width="7"/>
      <polygon points="385,428 480,338 525,428" fill="#f3dfc1"/>
      <line x1="400" y1="413" x2="512" y2="413" stroke="#c53030" stroke-width="7"/>
    </g>
  `),
};

for (const [name, svg] of Object.entries(ITEMS)) {
  fs.writeFileSync(path.join(CATALOG_DIR, name), svg, 'utf8');
}

console.log(`[DONE] Generated ${Object.keys(ITEMS).length} catalog visuals and copied ${LOGO_FILES.length} logos.`);
