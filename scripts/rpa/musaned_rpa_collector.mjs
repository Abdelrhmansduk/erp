/**
 * Musaned Full-Detail RPA Collector (Playwright, SPA-safe, multi-portal)
 * =====================================================================
 * Supported portals:
 *   --portal tawtheeq  -> https://tawtheeq.musaned.com.sa  (eTawtheeq / partnership & employment)
 *   --portal pros      -> https://pros.musaned.com.sa      (Musaned recruitment offices portal)
 *
 * Flow:
 * 1. Opens the portal in a persistent, maximized browser (separate session per portal + company).
 * 2. Operator logs in manually (Wahid / Nafath / OTP / CAPTCHA are never automated).
 * 3. Collector opens every sidebar section it finds (no page reloads, no logout links).
 * 4. Operator opens ONE record details page per section so real detail APIs are learned.
 * 5. Collector, inside the same session:
 *    - Detects every paginated list API (Spring `content/totalPages` or `data/items + total`)
 *      and fetches ALL pages.
 *    - Fetches the detail record for every row (learned + probed endpoints).
 *    - Throttles, retries on 429/5xx, refreshes the session on 401.
 *    - Checkpoints details to disk so interrupted runs resume.
 * 6. Saves one JSON snapshot to scripts/rpa/output/ for the ERP auto-distributor.
 *
 * Usage:
 *   node scripts/rpa/musaned_rpa_collector.mjs --portal pros --company SAF
 *   node scripts/rpa/musaned_rpa_collector.mjs --portal tawtheeq --company SAF --details all
 *   node scripts/rpa/musaned_rpa_collector.mjs --portal pros --company SAF --pages 2
 */

import fs from 'node:fs/promises';
import { createWriteStream, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import readline from 'node:readline';

const args = process.argv.slice(2);
const getArg = (flag, fallback) => {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
};

if (args.includes('--help')) {
  console.log(`
Musaned Full-Detail RPA Collector
Options:
  --portal <NAME>       pros | tawtheeq | all [default: pros]
  --company <CODE>      Company code (SAF, WAS, MAR, YAQ, TOP, DAR) [default: SAF]
  --full                Scan every page (default is incremental: stop at already-known records)
  --manual              Wait for ENTER at each step instead of running fully automatically
  --no-push             Do not upload the snapshot into the ERP automatically
  --erp-url <URL>       ERP page that receives the snapshot [default: https://kas-erp.com/workspace/musaned-sync]
  --login-timeout <S>   Seconds to wait for a manual login when the session expired [default: 600]
  --pages <N>           Max pages per list, 0 = all pages [default: 0]
  --size <S>            Requested page size [default: 100]
  --details <MODE>      contracts | all | none [default: contracts]
  --details-limit <N>   Max detail records per list, 0 = all [default: 0]
  --delay <MS>          Base delay between requests, random jitter added [default: 1200]
  --concurrency <N>     Parallel detail workers (1-4) [default: 1]
  --max-requests <N>    Stop safely after N API requests in this run, 0 = no cap [default: 2500]
  --help                Show this help message
`);
  process.exit(0);
}

const PORTALS = {
  tawtheeq: {
    baseUrl: 'https://tawtheeq.musaned.com.sa',
    startPath: '/dashboard',
    homePath: '/dashboard',
    seedLists: [
      'https://api-tawtheeq.musaned.com.sa/api/search/employment?sort=createdAt,DESC',
      'https://api-tawtheeq.musaned.com.sa/api/search/employment/pending?sort=createdAt,DESC',
      'https://api-tawtheeq.musaned.com.sa/api/search/partnership/contracts?sort=createdAt,DESC',
      'https://api-tawtheeq.musaned.com.sa/api/search/employers?sort=createdAt,DESC',
      'https://api-tawtheeq.musaned.com.sa/api/search/hrpool?sort=createdAt,DESC',
      'https://api-tawtheeq.musaned.com.sa/api/organizations/epro?sort=createdAt,DESC',
    ],
  },
  pros: {
    baseUrl: 'https://pros.musaned.com.sa',
    startPath: '/login',
    homePath: '/',
    // Seeded so they are fetched even if the operator did not open them (404s are skipped)
    seedLists: [
      'https://econtracting.musaned.com.sa/api/office/contracts?page=0',
      'https://econtracting.musaned.com.sa/api/office/requests?page=0',
      'https://econtracting.musaned.com.sa/api/office/financials?page=0',
      'https://econtracting.musaned.com.sa/api/office/contractcancelrequests?page=0',
      'https://refunds.musaned.com.sa/api/v1/pro/refunds?page=1',
      'https://laborer-interview.musaned.com.sa/api/pros/interviews?page=1',
    ],
  },
};

const PORTAL = String(getArg('--portal', 'pros')).toLowerCase();

// --portal all: run each portal in its own process, one after another
if (PORTAL === 'all') {
  const self = fileURLToPath(import.meta.url);
  const passthrough = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--portal') {
      i += 1;
      continue;
    }
    passthrough.push(args[i]);
  }
  let failed = 0;
  for (const name of ['pros', 'tawtheeq']) {
    console.log(`\n================ Musaned portal: ${name} ================`);
    const r = spawnSync(process.execPath, [self, '--portal', name, ...passthrough], { stdio: 'inherit' });
    if (r.status !== 0) failed += 1;
  }
  process.exit(failed > 0 ? 1 : 0);
}

if (!PORTALS[PORTAL]) {
  console.error(`[ERROR] Unknown portal "${PORTAL}". Use --portal tawtheeq, pros or all`);
  process.exit(1);
}
const CFG = PORTALS[PORTAL];
const COMPANY_ID = getArg('--company', 'SAF').toUpperCase();
const MAX_PAGES = Math.max(0, Number(getArg('--pages', '0')) || 0);
const PAGE_SIZE = Math.max(10, Number(getArg('--size', '100')) || 100);
const DETAILS_MODE = String(getArg('--details', 'contracts')).toLowerCase();
const DETAILS_LIMIT = Math.max(0, Number(getArg('--details-limit', '0')) || 0);
const DELAY_MS = Math.max(300, Number(getArg('--delay', '1200')) || 1200);
const CONCURRENCY = Math.min(4, Math.max(1, Number(getArg('--concurrency', '1')) || 1));
const MAX_REQUESTS = Math.max(0, Number(getArg('--max-requests', '2500')) || 0);
const FULL_SCAN = args.includes('--full');
const MANUAL = args.includes('--manual');
const PUSH_TO_ERP = !args.includes('--no-push');
const ERP_URL = getArg('--erp-url', 'https://kas-erp.com/workspace/musaned-sync');
const LOGIN_TIMEOUT_MS = Math.max(60, Number(getArg('--login-timeout', '600')) || 600) * 1000;
// Incremental mode: always read at least this many pages before stopping on known records
const MIN_INCREMENTAL_PAGES = 2;

const BASE_URL = CFG.baseUrl;
// Keep the original tawtheeq profile folder name so existing logged-in sessions are reused
const SESSION_KEY = PORTAL === 'tawtheeq' ? COMPANY_ID : `${PORTAL}-${COMPANY_ID}`;
// Browser profiles live OUTSIDE the OneDrive project folder: OneDrive syncing/locking Chrome
// profile files corrupts them ("profile error" dialog) and would upload session cookies to the cloud.
const PROFILE_ROOT =
  process.env.MUSANED_RPA_PROFILE_DIR ||
  path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'KAS-Musaned-RPA', 'profiles');
const PROFILE_DIR = path.join(PROFILE_ROOT, SESSION_KEY);
const OUTPUT_DIR = path.resolve(process.cwd(), 'scripts/rpa/output');
const CACHE_DIR = path.resolve(process.cwd(), 'scripts/rpa/cache');
const DETAILS_CACHE_FILE = path.join(CACHE_DIR, `${SESSION_KEY}-details.ndjson`);
const SEEN_FILE = path.join(CACHE_DIR, `${SESSION_KEY}-seen.json`);

/** Change signature of a list row: id + last-modified marker (or status). */
const rowSignature = (r) =>
  `${r?.id ?? ''}|${r?.modifiedAt ?? r?.updated_at ?? r?.updatedAt ?? r?.status ?? r?.new_status ?? ''}`;

const PAGE_PARAMS = ['page', 'pageNumber', 'pageIndex', 'PageNumber', 'PageIndex', 'currentPage', 'pageNo'];
const SIZE_PARAMS = ['size', 'pageSize', 'PageSize', 'limit', 'perPage', 'per_page'];

// Fallback detail URL guesses (relative to the list's API origin)
const DETAIL_GUESSES = {
  employment: ['/api/employment/{id}', '/api/employments/{id}'],
  partnership: ['/api/partnership/contracts/{id}', '/api/partnership-contracts/{id}'],
  transfer: ['/api/transfer/contracts/{id}', '/api/transfer-contracts/{id}'],
  contract: [
    '/api/office/contracts/bill/{id}?expand[]=bill&expand[]=offer.contractRequest',
    '/api/office/contracts/{id}',
    '/api/contracts/{id}',
  ],
  complaint: ['/api/complaints/{id}', '/api/complaint/{id}'],
  employers: ['/api/employers/{id}', '/api/employer/{id}'],
  hrpool: ['/api/hrpool/{id}', '/api/hr-pool/{id}', '/api/candidates/{id}'],
  epro: ['/api/organizations/{id}', '/api/organizations/epro/{id}'],
};

// Human-like pacing: base delay plus 0-100% random jitter
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pace = () => sleep(DELAY_MS + Math.floor(Math.random() * DELAY_MS));
let requestCount = 0;
let budgetExhausted = false;

function waitForEnter(promptText) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(promptText, () => {
      rl.close();
      resolve();
    });
  });
}

function isMusanedHost(url) {
  try {
    return new URL(url).hostname.endsWith('musaned.com.sa');
  } catch {
    return false;
  }
}

function shouldIgnoreUrl(url) {
  const u = url.toLowerCase();
  return (
    u.includes('/version.json') ||
    u.includes('/assets/') ||
    u.includes('/i18n/') ||
    u.includes('/translations/') ||
    u.includes('/api/notification') ||
    u.includes('/api/booking/') ||
    u.includes('/lookups') ||
    u.includes('/lookup/')
  );
}

function classifyEndpoint(url) {
  const u = url.toLowerCase();
  if (u.includes('complaint') || u.includes('dispute') || u.includes('ticket')) return 'complaints';
  if (u.includes('refund') || u.includes('cancel')) return 'refunds';
  if (u.includes('transfer') || u.includes('sponsorship')) return 'transfers';
  if (u.includes('hrpool') || u.includes('followup') || u.includes('arrival') || u.includes('medical') || u.includes('/organizations/')) {
    return 'followup';
  }
  if (u.includes('contract') || u.includes('employment') || u.includes('employer') || u.includes('visa') || u.includes('payment') || u.includes('order') || u.includes('request')) {
    return 'contracts';
  }
  return 'other';
}

function listKeyword(listPath) {
  const p = listPath.toLowerCase();
  if (p.includes('complaint')) return 'complaint';
  if (p.includes('employment')) return 'employment';
  if (p.includes('partnership')) return 'partnership';
  if (p.includes('transfer')) return 'transfer';
  if (p.includes('employers')) return 'employers';
  if (p.includes('hrpool')) return 'hrpool';
  if (p.includes('epro') || p.includes('organizations')) return 'epro';
  if (p.includes('contract') || p.includes('order') || p.includes('request')) return 'contract';
  return 'other';
}

function wantsDetails(keyword) {
  if (DETAILS_MODE === 'none') return false;
  if (DETAILS_MODE === 'all') return keyword !== 'other';
  return ['employment', 'partnership', 'transfer', 'contract', 'complaint'].includes(keyword);
}

/** Returns { rows, totalPages, totalElements, shape } when the body looks like a paginated list. */
function readListBody(body, requestedSize) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  // Spring Data: { content: [], totalPages, totalElements, last }
  if (Array.isArray(body.content) && ('totalPages' in body || 'totalElements' in body)) {
    return { rows: body.content, totalPages: Number(body.totalPages) || 1, totalElements: body.totalElements, last: body.last, shape: 'spring' };
  }
  // Laravel: { data: [], meta: { total, last_page, per_page, current_page }, links: { next } }
  const laravelMeta = body.meta && typeof body.meta === 'object' ? body.meta : null;
  if (Array.isArray(body.data) && (laravelMeta || 'last_page' in body || 'current_page' in body)) {
    const m = laravelMeta || body;
    return {
      rows: body.data,
      totalPages: Number(m.last_page) || 1,
      totalElements: m.total,
      last: body.links ? body.links.next === null : undefined,
      shape: 'laravel',
    };
  }
  // Laravel paginator nested under data: { data: { data: [], total, last_page } }
  if (body.data && typeof body.data === 'object' && Array.isArray(body.data.data) && ('last_page' in body.data || 'total' in body.data)) {
    return { rows: body.data.data, totalPages: Number(body.data.last_page) || 1, totalElements: body.data.total, last: body.data.next_page_url === null, shape: 'laravel' };
  }
  const container = body.data && typeof body.data === 'object' && !Array.isArray(body.data) ? body.data : body;
  for (const key of ['items', 'data', 'records', 'results', 'list', 'rows']) {
    if (Array.isArray(container[key])) {
      const total = Number(
        container.totalCount ?? container.total ?? container.totalRecords ?? container.totalItems ?? container.count ?? body.totalCount ?? body.total
      );
      if (!Number.isFinite(total)) return null;
      const size = Number(container.pageSize ?? container.size ?? container.per_page ?? requestedSize) || requestedSize;
      return { rows: container[key], totalPages: Math.max(1, Math.ceil(total / size)), totalElements: total, shape: 'generic' };
    }
  }
  return null;
}

function stripPaging(url, shape) {
  const u = new URL(url);
  const pageParam = PAGE_PARAMS.find((p) => u.searchParams.has(p)) || 'page';
  const observedSize = SIZE_PARAMS.find((p) => u.searchParams.has(p));
  const sizeParam = observedSize || (shape === 'laravel' ? 'per_page' : 'size');
  const observedPage = u.searchParams.get(pageParam);
  // Use the numbering the portal itself used; Laravel is 1-based, Spring is 0-based
  const firstPage = observedPage !== null ? (Number(observedPage) >= 1 ? 1 : 0) : shape === 'laravel' ? 1 : 0;
  for (const p of PAGE_PARAMS) u.searchParams.delete(p);
  for (const p of SIZE_PARAMS) u.searchParams.delete(p);
  return { base: u.toString(), pageParam, sizeParam, firstPage };
}

async function run() {
  let playwright;
  try {
    playwright = await import('playwright');
  } catch {
    console.error('[ERROR] Playwright is not installed. Run: npm install playwright --no-save');
    process.exit(1);
  }

  await fs.mkdir(PROFILE_DIR, { recursive: true });
  await fs.mkdir(OUTPUT_DIR, { recursive: true });
  await fs.mkdir(CACHE_DIR, { recursive: true });

  const detailsCache = new Map();
  if (existsSync(DETAILS_CACHE_FILE)) {
    for (const line of readFileSync(DETAILS_CACHE_FILE, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        const rec = JSON.parse(line);
        detailsCache.set(`${rec.listPath}|${rec.id}|${rec.template}|${rec.sig ?? ''}`, rec);
      } catch {
        // ignore corrupt line
      }
    }
    console.log(`[RESUME] Loaded ${detailsCache.size} cached detail records.`);
  }
  const detailsStream = createWriteStream(DETAILS_CACHE_FILE, { flags: 'a' });

  // Incremental mode: signatures of list rows already collected in previous runs
  const seenByList = new Map();
  if (existsSync(SEEN_FILE)) {
    try {
      const raw = JSON.parse(readFileSync(SEEN_FILE, 'utf8'));
      for (const [k, v] of Object.entries(raw)) seenByList.set(k, new Set(Array.isArray(v) ? v : []));
    } catch {
      // ignore corrupt seen file; next run rebuilds it
    }
  }
  let apiHits = 0;

  const context = await playwright.chromium.launchPersistentContext(PROFILE_DIR, {
    headless: false,
    acceptDownloads: true,
    viewport: null,
    args: ['--start-maximized'],
  });

  const captured = { contracts: [], followup: [], complaints: [], refunds: [], transfers: [], other: [] };
  const observedUrls = new Set();
  const listEndpoints = new Map(); // base -> { base, pageParam, sizeParam, firstPage }
  for (const seed of CFG.seedLists) {
    const info = stripPaging(seed, seed.includes('page=1') ? 'laravel' : 'spring');
    listEndpoints.set(info.base, info);
  }
  const authByOrigin = new Map(); // api origin -> Authorization header
  let latestBearer = '';

  const attachListener = (targetPage) => {
    targetPage.on('request', (req) => {
      if (!isMusanedHost(req.url())) return;
      const auth = req.headers()['authorization'] || '';
      if (auth.toLowerCase().startsWith('bearer ')) {
        authByOrigin.set(new URL(req.url()).origin, auth);
        latestBearer = auth;
      }
    });
    targetPage.on('response', async (res) => {
      try {
        const url = res.url();
        if (!isMusanedHost(url) || shouldIgnoreUrl(url)) return;
        const ct = (res.headers()['content-type'] || '').toLowerCase();
        if (!ct.includes('json')) return;
        if (res.status() < 200 || res.status() >= 300) return;
        const body = await res.json();
        observedUrls.add(url);
        if (new URL(url).pathname.includes('/api/')) apiHits += 1;
        const list = readListBody(body, PAGE_SIZE);
        // Always keep what the portal itself returned, even for lists (first page is never lost)
        captured[classifyEndpoint(url)].push({ url, status: res.status(), capturedAt: new Date().toISOString(), body });
        if (list) {
          const info = stripPaging(url, list.shape);
          listEndpoints.set(info.base, info);
          console.log(`[OBSERVED LIST] ${url} (${list.totalElements ?? '?'} rows)`);
        } else {
          console.log(`[OBSERVED] ${url}`);
        }
      } catch {
        // ignore
      }
    });
  };

  context.on('page', attachListener);
  const page = context.pages()[0] || (await context.newPage());
  attachListener(page);

  console.log(`[INFO] Opening Musaned "${PORTAL}" for ${COMPANY_ID}: ${BASE_URL}${CFG.startPath}`);
  await page.goto(`${BASE_URL}${CFG.startPath}`, { waitUntil: 'domcontentloaded', timeout: 60000 });

  const waitForLogin = async () => {
    const deadline = Date.now() + LOGIN_TIMEOUT_MS;
    let announced = false;
    let stableSince = 0;
    let manualKickoff = false;
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.once('line', () => {
      manualKickoff = true;
    });

    try {
      while (Date.now() < deadline) {
        if (manualKickoff) return true;
        const url = page.url();
        let pathname = '';
        try {
          pathname = new URL(url).pathname.toLowerCase();
        } catch {
          pathname = url.toLowerCase();
        }
        const onAuthHost = /accounts\.wahid\.sa|nafath/i.test(url);
        const onLoginPath = /^\/(login|signin|auth)(\/|$)/i.test(pathname);
        const onPortal = url.startsWith(BASE_URL) && !onAuthHost && !onLoginPath;
        const hasSession = authByOrigin.size > 0 || apiHits >= 1;
        if (onPortal && hasSession) {
          if (!stableSince) stableSince = Date.now();
          if (Date.now() - stableSince >= 3000) return true;
        } else {
          stableSince = 0;
          if (!announced) {
            announced = true;
            console.log(
              `[LOGIN] Waiting for login in browser (auto-starts after login, or press ENTER anytime to force start)...`
            );
          }
        }
        await sleep(1500);
      }
      return false;
    } finally {
      rl.close();
    }
  };

  if (MANUAL) {
    await waitForEnter('\n[STEP 1] Log in. When the main portal page is visible, press ENTER...\n');
  } else {
    const ok = await waitForLogin();
    if (!ok) {
      console.error('[LOGIN] Timed out waiting for login. Nothing was collected; run again when you can log in.');
      detailsStream.end();
      await context.close();
      process.exit(2);
    }
    console.log('[LOGIN] Session active. Starting automatic collection...');
  }

  // Open every internal navigation/sidebar section once (never login/logout/external links)
  try {
    // Expand collapsed menu groups first so nested sections become visible in DOM
    await page.evaluate(() => {
      const toggles = document.querySelectorAll(
        'nav [aria-expanded="false"], aside [aria-expanded="false"], [class*="side"] [aria-expanded="false"], ' +
          '[class*="drawer"] [aria-expanded="false"], [class*="menu"] [aria-expanded="false"]'
      );
      for (const el of Array.from(toggles)) {
        try {
          el.click();
        } catch {
          // ignore
        }
      }
    });
    await page.waitForTimeout(1000);

    const links = await page.evaluate((portalOrigin) => {
      const seen = new Set();
      const out = [];
      const candidates = document.querySelectorAll(
        'nav a[href], aside a[href], [class*="side"] a[href], [class*="drawer"] a[href], [class*="menu"] a[href], [role="navigation"] a[href]'
      );
      const anchors = candidates.length > 0 ? Array.from(candidates) : Array.from(document.querySelectorAll('a[href]'));

      for (const a of anchors) {
        const rawHref = (a.getAttribute('href') || '').trim();
        const targetAttr = (a.getAttribute('target') || '').toLowerCase();
        const text = (a.textContent || '').replace(/\s+/g, ' ').trim();
        if (!rawHref || rawHref === '#' || rawHref.startsWith('javascript:') || rawHref.startsWith('mailto:') || rawHref.startsWith('tel:')) {
          continue;
        }
        let resolved;
        try {
          resolved = new URL(rawHref, window.location.href);
        } catch {
          continue;
        }
        // Stay STRICTLY inside the selected portal origin (never jump from pros -> tawtheeq or wahid)
        if (resolved.origin !== portalOrigin) continue;
        if (targetAttr === '_blank') continue;
        if (resolved.href === window.location.href) continue;
        if (/\.(pdf|zip|xlsx?|csv|png|jpe?g)$/i.test(resolved.pathname)) continue;
        if (
          /tawtheeq|wahid|\/(login|logout|signout|sign-out|terms|profile|auth)/i.test(resolved.href) ||
          /توثيق|واحد|خروج|تسجيل|تغيير|الشروط|كلمة المرور|logout/i.test(text)
        ) {
          continue;
        }
        const key = `${resolved.origin}${resolved.pathname}${resolved.hash}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ rawHref, fullUrl: resolved.href, text });
      }
      return out;
    }, BASE_URL);

    console.log(`[AUTO] Discovered ${links.length} internal sections on ${BASE_URL}.`);
    for (const { rawHref, fullUrl, text } of links) {
      try {
        console.log(`[AUTO] Opening ${text || rawHref} (${fullUrl})`);
        const link = page.locator(`a[href="${rawHref}"]`).first();
        if ((await link.count()) > 0 && (await link.isVisible())) {
          await link.click({ timeout: 5000 });
        } else {
          await page.evaluate((h) => {
            const el = document.querySelector(`a[href="${CSS.escape(h)}"]`) || document.querySelector(`a[href="${h}"]`);
            if (el) el.click();
          }, rawHref);
        }
        await page.waitForTimeout(2500);
        // Safety guard: if an in-app route redirected outside BASE_URL (e.g. to tawtheeq), go right back
        if (!page.url().startsWith(BASE_URL)) {
          console.warn(`[GUARD] Left ${BASE_URL} (${page.url()}); returning to ${BASE_URL}...`);
          await page.goBack({ waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {});
          await page.waitForTimeout(1500);
        }
      } catch (err) {
        console.warn(`[WARN] Could not open ${rawHref}: ${err.message}`);
      }
    }
  } catch (err) {
    console.warn(`[WARN] Sidebar discovery failed: ${err.message}`);
  }

  if (MANUAL) {
    await waitForEnter(
      '\n[STEP 2] To capture FULL details, open ONE record details page in each section you need\n' +
        '  (a contract, an employer, a worker/candidate, a transfer, a complaint...).\n' +
        '  Expand any sub-tabs inside the record (payments, visa, arrival). Then press ENTER...\n'
    );
  } else {
    await sleep(2000);
  }

  const readTokenFromStorage = async () => {
    try {
      return await page.evaluate(() => {
        const findToken = (val) => {
          try {
            const parsed = JSON.parse(val);
            return parsed?.access_token || parsed?.accessToken || parsed?.token || '';
          } catch {
            return /^ey[\w-]+\.[\w-]+\.[\w-]+$/.test(val) ? val : '';
          }
        };
        for (const store of [window.sessionStorage, window.localStorage]) {
          for (let i = 0; i < store.length; i++) {
            const t = findToken(store.getItem(store.key(i) || '') || '');
            if (t) return `Bearer ${t}`;
          }
        }
        return '';
      });
    } catch {
      return '';
    }
  };

  const refreshSession = async () => {
    console.log('[AUTH] Refreshing session...');
    try {
      const home = page.locator(`a[href="${CFG.homePath}"]`).first();
      if ((await home.count()) > 0) await home.click();
    } catch {
      // ignore
    }
    await sleep(3000);
    const t = await readTokenFromStorage();
    if (t) {
      latestBearer = t;
      for (const origin of authByOrigin.keys()) authByOrigin.set(origin, t);
    }
  };

  const storageToken = await readTokenFromStorage();
  const authFor = (url) => {
    const origin = new URL(url).origin;
    return authByOrigin.get(origin) || latestBearer || storageToken || '';
  };

  const apiGet = async (url) => {
    if (MAX_REQUESTS > 0 && requestCount >= MAX_REQUESTS) {
      if (!budgetExhausted) {
        budgetExhausted = true;
        console.warn(`\n[SAFE STOP] Reached --max-requests ${MAX_REQUESTS}. Saving progress; rerun later to continue.`);
      }
      return { ok: false, status: -2 };
    }
    let lastError = '';
    for (let attempt = 0; attempt < 5; attempt++) {
      requestCount += 1;
      let result;
      const auth = authFor(url);
      try {
        // Browser-context HTTP client: shares the session cookies but is NOT subject to CORS
        // (in-page cross-origin fetch failed with network errors on pros sub-domains).
        const headers = {
          Accept: 'application/json, text/plain, */*',
          Origin: BASE_URL,
          Referer: `${BASE_URL}/`,
          'X-Requested-With': 'XMLHttpRequest',
        };
        if (auth) headers.Authorization = auth;
        const resp = await context.request.get(url, { headers, failOnStatusCode: false, timeout: 60000 });
        const ct = (resp.headers()['content-type'] || '').toLowerCase();
        if (!resp.ok() || !ct.includes('json')) {
          result = { ok: false, status: resp.status() };
          if (resp.ok()) lastError = `non-JSON response (${ct || 'no content-type'})`;
        } else {
          result = { ok: true, status: resp.status(), json: await resp.json() };
        }
      } catch (err) {
        lastError = err.message;
        result = { ok: false, status: 0, error: err.message };
      }
      if (result.ok) return result;
      if (result.status === 401) {
        await refreshSession();
        continue;
      }
      if (result.status === 429) {
        // The portal is asking us to slow down: back off hard instead of hammering it
        console.warn('\n[RATE LIMIT] HTTP 429 received. Pausing 60s...');
        await sleep(60000 * (attempt + 1));
        continue;
      }
      if (result.status === 403) {
        console.warn('\n[SAFE STOP] HTTP 403 (access refused). Stopping requests to protect the account.');
        budgetExhausted = true;
        return result;
      }
      if (result.status >= 500 || result.status === 0) {
        await sleep(3000 * (attempt + 1));
        continue;
      }
      return result;
    }
    console.warn(`\n[HTTP] Gave up on ${url}${lastError ? ` (${lastError})` : ' (repeated 401/5xx)'}`);
    return { ok: false, status: -1 };
  };

  // ---------- Phase A: every page of every list ----------
  const listRows = new Map(); // listKey (origin+path) -> { origin, rows }
  console.log(
    `\n[LISTS] ${FULL_SCAN ? 'FULL scan' : 'Incremental scan (stops at already-known records)'}; ` +
      `${MAX_PAGES === 0 ? 'no page cap' : `max ${MAX_PAGES} pages`} for ${listEndpoints.size} list endpoints...`
  );
  for (const info of listEndpoints.values()) {
    const u = new URL(info.base);
    const listKey = `${u.origin}${u.pathname}`;
    const rows = listRows.get(listKey)?.rows || [];
    const seen = seenByList.get(listKey) || new Set();
    const hadHistory = seen.size > 0;
    let totalPages = 1;
    let useSize = true;
    for (let i = 0; i < totalPages; i++) {
      if (MAX_PAGES > 0 && i >= MAX_PAGES) break;
      const pu = new URL(info.base);
      pu.searchParams.set(info.pageParam, String(info.firstPage + i));
      if (useSize) pu.searchParams.set(info.sizeParam, String(PAGE_SIZE));
      const pagedUrl = pu.toString();
      const res = await apiGet(pagedUrl);
      if (!res.ok) {
        if (i === 0 && useSize && (res.status === 400 || res.status === 422)) {
          // Portal rejected our page-size parameter: retry with its own default size
          useSize = false;
          i -= 1;
          continue;
        }
        console.warn(`\n[LISTS] HTTP ${res.status} on ${pagedUrl} (skipped)`);
        break;
      }
      const list = readListBody(res.json, PAGE_SIZE);
      if (!list) {
        if (i === 0 && useSize) {
          useSize = false;
          i -= 1;
          continue;
        }
        console.warn(`\n[LISTS] Unrecognized list shape on ${pagedUrl}: ${JSON.stringify(res.json).slice(0, 200)}`);
        break;
      }
      if (i === 0 && useSize && list.rows.length === 0 && Number(list.totalElements) > 0) {
        // Size parameter silently broke the query: retry without it
        useSize = false;
        i -= 1;
        continue;
      }
      totalPages = list.totalPages;
      rows.push(...list.rows);
      const newOnPage = list.rows.filter((r) => !seen.has(rowSignature(r))).length;
      captured[classifyEndpoint(pagedUrl)].push({ url: pagedUrl, status: res.status, capturedAt: new Date().toISOString(), body: res.json });
      process.stdout.write(`\r[LISTS] ${u.pathname} page ${i + 1}/${totalPages} -> ${rows.length}/${list.totalElements ?? '?'} rows (new/changed on page: ${newOnPage})   `);
      if (list.last === true || list.rows.length === 0) break;
      if (!FULL_SCAN && hadHistory && i + 1 >= MIN_INCREMENTAL_PAGES && newOnPage === 0) {
        process.stdout.write(`\n[LISTS] ${u.pathname}: no new or changed records; stopping early (use --full for a complete rescan).`);
        break;
      }
      await pace();
    }
    process.stdout.write('\n');
    for (const r of rows) seen.add(rowSignature(r));
    seenByList.set(listKey, seen);
    listRows.set(listKey, { origin: u.origin, path: u.pathname, rows });
  }

  try {
    const out = {};
    for (const [k, v] of seenByList) out[k] = Array.from(v);
    writeFileSync(SEEN_FILE, JSON.stringify(out));
  } catch (err) {
    console.warn(`[WARN] Could not save incremental state: ${err.message}`);
  }

  // ---------- Phase B: learn detail URL templates ----------
  const rowId = (r) => String(r?.id ?? r?.Id ?? r?.uuid ?? r?.requestId ?? r?.contractId ?? r?.orderId ?? '');
  const templatesByList = new Map();
  for (const [listKey, { path: listPath, rows }] of listRows) {
    const ids = new Set(rows.map(rowId).filter(Boolean));
    const templates = new Set();
    for (const url of observedUrls) {
      const u = new URL(url);
      if (u.pathname === listPath || u.pathname.includes('/search')) continue;
      const segs = u.pathname.split('/');
      const idx = segs.findIndex((s) => ids.has(s));
      if (idx !== -1) {
        segs[idx] = '{id}';
        templates.add(`${u.origin}${segs.join('/')}${u.search}`);
        continue;
      }
      for (const [k, v] of u.searchParams) {
        if (ids.has(v)) {
          const tu = new URL(url);
          tu.searchParams.set(k, '{id}');
          templates.add(tu.toString().replace(encodeURIComponent('{id}'), '{id}'));
        }
      }
    }
    templatesByList.set(listKey, templates);
  }

  for (const [listKey, { origin, path: listPath, rows }] of listRows) {
    const keyword = listKeyword(listPath);
    if (!wantsDetails(keyword) || rows.length === 0) continue;
    const templates = templatesByList.get(listKey);
    if (templates.size === 0) {
      const probeId = rowId(rows[0]);
      for (const guess of DETAIL_GUESSES[keyword] || []) {
        const candidate = `${origin}${guess}`;
        const res = await apiGet(candidate.replace('{id}', encodeURIComponent(probeId)));
        if (res.ok && res.json && typeof res.json === 'object' && !Array.isArray(res.json) && !readListBody(res.json, PAGE_SIZE)) {
          templates.add(candidate);
          console.log(`[DETAILS] Probed detail endpoint for ${listPath}: ${guess}`);
          break;
        }
        await pace();
      }
    }
    if (templates.size === 0) {
      console.warn(`[DETAILS] No detail endpoint learned for ${listPath}. Open one record of this section in STEP 2 and rerun.`);
    } else {
      console.log(`[DETAILS] ${listPath} -> ${Array.from(templates).join(' , ')}`);
    }
  }

  // ---------- Phase C: fetch details (resumable) ----------
  const detailItems = [];
  for (const [listKey, { path: listPath, rows }] of listRows) {
    const keyword = listKeyword(listPath);
    const templates = Array.from(templatesByList.get(listKey) || []);
    if (!wantsDetails(keyword) || templates.length === 0) continue;

    const sigById = new Map(rows.map((r) => [rowId(r), rowSignature(r)]));
    const ids = Array.from(new Set(rows.map(rowId).filter(Boolean)));
    const limitedIds = DETAILS_LIMIT > 0 ? ids.slice(0, DETAILS_LIMIT) : ids;
    const jobs = [];
    for (const id of limitedIds) for (const template of templates) jobs.push({ id, template });

    let done = 0;
    let fetched = 0;
    let cursor = 0;
    const worker = async () => {
      while (cursor < jobs.length && !budgetExhausted) {
        const job = jobs[cursor++];
        const sig = sigById.get(job.id) || '';
        const cacheKey = `${listPath}|${job.id}|${job.template}|${sig}`;
        let rec = detailsCache.get(cacheKey);
        if (!rec) {
          const url = job.template.replace('{id}', encodeURIComponent(job.id));
          const res = await apiGet(url);
          if (res.ok) {
            rec = { listPath, id: job.id, template: job.template, sig, url, body: res.json };
            detailsCache.set(cacheKey, rec);
            detailsStream.write(`${JSON.stringify(rec)}\n`);
            fetched += 1;
          }
          await pace();
        }
        if (rec) detailItems.push(rec);
        done += 1;
        if (done % 25 === 0 || done === jobs.length) {
          process.stdout.write(`\r[DETAILS] ${listPath}: ${done}/${jobs.length} (new ${fetched})   `);
        }
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    process.stdout.write('\n');
  }

  detailsStream.end();

  const outFile = path.join(OUTPUT_DIR, `musaned-${PORTAL}-${COMPANY_ID}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  const listsSummary = {};
  for (const { origin, path: p, rows } of listRows.values()) listsSummary[`${origin}${p}`] = rows.length;
  const summary = {
    portal: PORTAL,
    lists: listsSummary,
    details: detailItems.length,
    complaints: captured.complaints.length,
    transfers: captured.transfers.length,
    other: captured.other.length,
  };

  await fs.writeFile(
    outFile,
    JSON.stringify({ portal: PORTAL, companyId: COMPANY_ID, collectedAt: new Date().toISOString(), summary, packages: { ...captured, details: detailItems } }),
    'utf8'
  );

  console.log('\n[SUMMARY]', JSON.stringify(summary, null, 2));
  console.log(`[SUCCESS] Saved full snapshot to: ${outFile}`);
  await context.close();

  if (PUSH_TO_ERP) {
    await pushSnapshotToErp(playwright, outFile);
  } else {
    console.log('[ERP] --no-push: upload the file manually from the "RPA (JSON)" button.');
  }
}

/**
 * Uploads the snapshot through the ERP's own "RPA (JSON)" import button, inside a dedicated
 * persistent ERP browser session. Uses the operator's ERP login (RLS enforced), no secrets.
 */
async function pushSnapshotToErp(playwright, outFile) {
  const erpProfile = path.join(PROFILE_ROOT, 'erp-session');
  await fs.mkdir(erpProfile, { recursive: true });
  console.log(`\n[ERP] Uploading snapshot to ${ERP_URL} ...`);
  const ctx = await playwright.chromium.launchPersistentContext(erpProfile, {
    headless: false,
    viewport: null,
    args: ['--start-maximized'],
  });
  try {
    const erp = ctx.pages()[0] || (await ctx.newPage());
    await erp.goto(ERP_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
    const inputSel = 'input[type="file"][accept*="json"]';
    const deadline = Date.now() + LOGIN_TIMEOUT_MS;
    let found = false;
    let announced = false;
    while (Date.now() < deadline) {
      if ((await erp.locator(inputSel).count()) > 0) {
        found = true;
        break;
      }
      if (!announced) {
        announced = true;
        console.log('[ERP] Waiting for the ERP page. If asked, log in to kas-erp.com once in this window (session is remembered).');
      }
      // Re-open the target page after login redirects
      if (!erp.url().includes('/workspace/musaned-sync') && !/login|auth/i.test(erp.url())) {
        await erp.goto(ERP_URL, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
      }
      await sleep(3000);
    }
    if (!found) {
      console.warn(`[ERP] Upload button not reachable. Upload manually: ${outFile}`);
      return;
    }
    await erp.locator(inputSel).first().setInputFiles(outFile);
    const outcome = erp.getByText(/تم ترحيل وتوزيع بيانات مساند|فشل قراءة ملف مساند/).first();
    await outcome.waitFor({ timeout: 15 * 60 * 1000 });
    const text = (await outcome.textContent()) || '';
    if (/فشل/.test(text)) {
      console.warn('[ERP] The ERP reported an import error. Check the notification in the ERP window.');
    } else {
      const detail = await erp
        .getByText(/تم توزيع \d+ سجل/)
        .first()
        .textContent()
        .catch(() => '');
      console.log(`[ERP] Imported and distributed successfully. ${detail || ''}`);
    }
    await sleep(3000);
  } catch (err) {
    console.warn(`[ERP] Automatic upload failed (${err.message}). Upload manually: ${outFile}`);
  } finally {
    await ctx.close();
  }
}

run().catch((err) => {
  console.error('[FATAL]', err);
  process.exit(1);
});
