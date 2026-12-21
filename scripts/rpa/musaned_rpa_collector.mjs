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
    startPath: '/',
    homePath: '/',
    // Seeded so they are fetched even if the operator did not open them (404s are skipped)
    seedLists: [
      'https://econtracting.musaned.com.sa/api/office/contracts?page=1',
      'https://econtracting.musaned.com.sa/api/office/requests?page=1',
      'https://econtracting.musaned.com.sa/api/office/financials?page=1',
      'https://econtracting.musaned.com.sa/api/office/contractcancelrequests?page=1',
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
  // DataTables: { draw, recordsTotal, recordsFiltered, data: [] }
  if (Array.isArray(body.data) && ('recordsTotal' in body || 'recordsFiltered' in body)) {
    const total = Number(body.recordsFiltered ?? body.recordsTotal ?? body.data.length) || 0;
    const size = Math.max(1, body.data.length || requestedSize);
    return {
      rows: body.data,
      totalPages: Math.max(1, Math.ceil(total / size)),
      totalElements: total,
      last: body.data.length === 0 || body.data.length >= total,
      shape: 'datatables',
    };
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
  if (shape === 'datatables' || u.searchParams.has('recordsTotal') || (u.searchParams.has('start') && u.searchParams.has('length'))) {
    u.searchParams.delete('start');
    u.searchParams.delete('length');
    u.searchParams.delete('draw');
    return { base: u.toString(), pageParam: 'start', sizeParam: 'length', firstPage: 0, isOffset: true };
  }
  const pageParam = PAGE_PARAMS.find((p) => u.searchParams.has(p)) || 'page';
  const observedSize = SIZE_PARAMS.find((p) => u.searchParams.has(p));
  const sizeParam = observedSize || (shape === 'laravel' ? 'per_page' : 'size');
  const observedPage = u.searchParams.get(pageParam);
  // Use the numbering the portal itself used; Laravel is 1-based, Spring is 0-based
  const firstPage = observedPage !== null ? (Number(observedPage) >= 1 ? 1 : 0) : shape === 'laravel' ? 1 : 0;
  for (const p of PAGE_PARAMS) u.searchParams.delete(p);
  for (const p of SIZE_PARAMS) u.searchParams.delete(p);
  return { base: u.toString(), pageParam, sizeParam, firstPage, isOffset: false };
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
  const extraHeadersByOrigin = new Map(); // api origin -> custom CSRF / tenant headers
  const discoveredContractIds = new Set(); // numeric contract IDs found in JSON or HTML
  const capturedBillContractIds = new Set(); // contract IDs already fetched via contracts/bill/{id}
  let latestBearer = '';

  const noteContractId = (raw) => {
    const s = String(raw ?? '').trim().replace(/^#/, '');
    if (/^\d{5,12}$/.test(s)) discoveredContractIds.add(s);
  };

  const harvestContractIdsFromJson = (url, body) => {
    const billMatch = String(url).match(/\/contracts(?:\/bill)?\/(\d{5,12})(?:[/?#]|$)/i);
    if (billMatch) {
      noteContractId(billMatch[1]);
      if (/\/contracts\/bill\//i.test(url)) capturedBillContractIds.add(billMatch[1]);
    }
    if (!body || typeof body !== 'object') return;
    const visitRow = (r) => {
      if (!r || typeof r !== 'object') return;
      noteContractId(r.contract_id ?? r.contractId ?? r?.contract?.id);
      if ('offer_id' in r || 'pro_id' in r || 'followup_number' in r) noteContractId(r.id);
    };
    if (Array.isArray(body)) {
      body.forEach(visitRow);
      return;
    }
    visitRow(body);
    for (const k of ['data', 'content', 'items', 'records', 'rows']) {
      if (Array.isArray(body[k])) body[k].forEach(visitRow);
    }
  };

  const attachListener = (targetPage) => {
    targetPage.on('request', (req) => {
      if (!isMusanedHost(req.url())) return;
      const origin = new URL(req.url()).origin;
      const hdrs = req.headers();
      const auth = hdrs['authorization'] || '';
      if (auth.toLowerCase().startsWith('bearer ')) {
        authByOrigin.set(origin, auth);
        latestBearer = auth;
      }
      const prev = extraHeadersByOrigin.get(origin) || {};
      for (const h of ['x-xsrf-token', 'x-csrf-token', 'x-pro-id', 'pro-id', 'x-organization-id', 'accept-language']) {
        if (hdrs[h]) prev[h] = hdrs[h];
      }
      if (Object.keys(prev).length > 0) extraHeadersByOrigin.set(origin, prev);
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
        harvestContractIdsFromJson(url, body);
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
  await page.bringToFront().catch(() => {});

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
        let hasDomMenu = false;
        if (onPortal && PORTAL === 'pros') {
          hasDomMenu = await page
            .evaluate(() => Boolean(document.querySelector('a[href*="logout"], nav a[href], aside a[href], .sidebar a[href]')))
            .catch(() => false);
        }
        const hasSession = authByOrigin.size > 0 || apiHits >= 1 || hasDomMenu;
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
  // On Musaned Pros (SSR + hybrid tables), also harvest HTML tables, sub-tabs, pagination, and contract IDs.
  const harvestedHtmlRows = [];
  const visitedHtmlPages = new Set();

  const harvestDomPage = async (sectionLabel = '') => {
    try {
      const snap = await page.evaluate((portalOrigin) => {
        const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
        const headingEl = document.querySelector('h1, h2, .page-title, .content-header h1, .breadcrumb li.active, main h3');
        const sectionTitle = clean(headingEl?.textContent || document.title || '');
        const sectionPath = window.location.pathname;
        const contractIds = [];
        const subTabs = [];

        // 1. Scan all links on page for contract IDs & sub-tabs
        for (const a of Array.from(document.querySelectorAll('a[href]'))) {
          const rawHref = (a.getAttribute('href') || '').trim();
          if (!rawHref || rawHref === '#' || rawHref.startsWith('javascript:')) continue;
          let resolved;
          try {
            resolved = new URL(rawHref, window.location.href);
          } catch {
            continue;
          }
          const m1 = resolved.pathname.match(/\/(?:office\/)?contracts(?:\/bill|\/show|\/view|\/details)?\/(\d{5,12})(?:\/|$)/i);
          if (m1) contractIds.push(m1[1]);
          const m2 = resolved.search.match(/[?&]contract(?:_id|Id)=(\d{5,12})(?:&|$)/i);
          if (m2) contractIds.push(m2[1]);

          if (
            resolved.origin === portalOrigin &&
            a.closest('.nav-tabs, .tabs, [role="tablist"], .sub-menu, .filter-tabs') &&
            !/tawtheeq|wahid|\/(login|logout|signout|sign-out|terms|profile|auth)/i.test(resolved.href)
          ) {
            subTabs.push({ rawHref, fullUrl: resolved.href, text: clean(a.textContent) });
          }
        }

        // 2. Extract all HTML <table> rows
        const rows = [];
        for (const table of Array.from(document.querySelectorAll('table'))) {
          const headerCells = Array.from(table.querySelectorAll('thead th, thead td'));
          const fallbackHeaders =
            headerCells.length > 0 ? headerCells : Array.from(table.querySelector('tr')?.querySelectorAll('th') || []);
          const headers = fallbackHeaders.map((th, idx) => clean(th.textContent) || `col_${idx}`);
          const bodyTrs = Array.from(table.querySelectorAll('tbody tr'));
          const trs = bodyTrs.length > 0 ? bodyTrs : Array.from(table.querySelectorAll('tr')).slice(headers.length > 0 ? 1 : 0);

          for (const tr of trs) {
            const tds = Array.from(tr.querySelectorAll('td'));
            if (tds.length <= 1) continue;
            const cells = tds.map((td) => clean(td.textContent));
            const joined = cells.join(' ');
            if (!joined || /لا توجد بيانات|لا يوجد|no data|no records|empty/i.test(joined) && tds.length <= 2) continue;
            const fields = {};
            cells.forEach((val, idx) => {
              const key = headers[idx] || `col_${idx}`;
              if (val && !fields[key]) fields[key] = val;
            });
            const rowLinks = Array.from(tr.querySelectorAll('a[href]'))
              .map((a) => {
                try {
                  return new URL(a.getAttribute('href') || '', window.location.href).href;
                } catch {
                  return '';
                }
              })
              .filter(Boolean);
            for (const href of rowLinks) {
              const m = href.match(/\/(?:office\/)?contracts(?:\/bill|\/show|\/view|\/details)?\/(\d{5,12})(?:[/?#]|$)/i);
              if (m) contractIds.push(m[1]);
            }
            for (const [h, val] of Object.entries(fields)) {
              if (/رقم العقد|عقد رقم|contract\s*(?:no|number|id|#)/i.test(h)) {
                const m = String(val).match(/#?(\d{5,12})\b/);
                if (m) contractIds.push(m[1]);
              }
            }
            rows.push({
              sectionPath,
              sectionTitle,
              pageUrl: window.location.href,
              headers,
              fields,
              cells,
              links: rowLinks,
            });
          }
        }

        // 3. Detect next pagination URL on same origin
        let nextPageUrl = '';
        const curUrl = new URL(window.location.href);
        const curPage = Number(curUrl.searchParams.get('page') || '1') || 1;
        const nextCandidates = [
          document.querySelector('a[rel="next"][href]'),
          document.querySelector('.pagination li.active + li a[href]'),
          document.querySelector('.pagination .page-item.active + .page-item a[href]'),
          document.querySelector('.pagination a[aria-label*="Next" i][href]'),
          document.querySelector('.pagination a[aria-label*="التالي"][href]'),
        ].filter(Boolean);
        for (const el of nextCandidates) {
          try {
            const u = new URL(el.getAttribute('href') || '', window.location.href);
            if (u.origin === portalOrigin && u.href !== window.location.href) {
              nextPageUrl = u.href;
              break;
            }
          } catch {
            // ignore
          }
        }
        if (!nextPageUrl) {
          for (const a of Array.from(document.querySelectorAll('.pagination a[href], nav[aria-label*="pagination" i] a[href], a[href*="page="]'))) {
            try {
              const u = new URL(a.getAttribute('href') || '', window.location.href);
              if (u.origin === portalOrigin && u.pathname === curUrl.pathname && Number(u.searchParams.get('page')) === curPage + 1) {
                nextPageUrl = u.href;
                break;
              }
            } catch {
              // ignore
            }
          }
        }

        return { rows, contractIds, subTabs, nextPageUrl, sectionTitle, sectionPath };
      }, BASE_URL);

      for (const id of snap.contractIds || []) noteContractId(id);
      if (Array.isArray(snap.rows) && snap.rows.length > 0) {
        harvestedHtmlRows.push(...snap.rows);
        console.log(
          `[HTML TABLE] ${sectionLabel || snap.sectionTitle || snap.sectionPath}: +${snap.rows.length} rows ` +
            `(total HTML rows: ${harvestedHtmlRows.length}, contract IDs: ${discoveredContractIds.size})`
        );
      }
      return snap;
    } catch {
      return { rows: [], contractIds: [], subTabs: [], nextPageUrl: '' };
    }
  };

  const crawlSectionWithPagination = async (sectionLabel) => {
    const htmlPageCap = MAX_PAGES > 0 ? MAX_PAGES : 200;
    let pageIdx = 0;
    let subTabsFound = [];
    while (pageIdx < htmlPageCap) {
      const curHref = page.url();
      visitedHtmlPages.add(curHref);
      const snap = await harvestDomPage(pageIdx === 0 ? sectionLabel : `${sectionLabel} (p.${pageIdx + 1})`);
      if (pageIdx === 0 && Array.isArray(snap.subTabs)) subTabsFound = snap.subTabs;
      pageIdx += 1;
      if (!PORTAL || PORTAL !== 'pros') break;
      if (!snap.nextPageUrl || visitedHtmlPages.has(snap.nextPageUrl) || snap.rows.length === 0) break;
      if (pageIdx >= htmlPageCap) break;
      try {
        await page.goto(snap.nextPageUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
        await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
        await page.waitForTimeout(900);
        if (!page.url().startsWith(BASE_URL)) break;
      } catch {
        break;
      }
    }
    return subTabsFound;
  };

  try {
    // Expand collapsed menu groups first so nested sections become visible in DOM
    await page.evaluate(() => {
      const toggles = document.querySelectorAll(
        'nav [aria-expanded="false"], aside [aria-expanded="false"], [class*="side"] [aria-expanded="false"], ' +
          '[class*="drawer"] [aria-expanded="false"], [class*="menu"] [aria-expanded="false"], [data-toggle="collapse"], [data-bs-toggle="collapse"]'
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

    if (PORTAL === 'pros') {
      await crawlSectionWithPagination('الرئيسية');
    }

    const links = await page.evaluate((portalOrigin) => {
      const seen = new Set();
      const out = [];
      const candidates = document.querySelectorAll(
        'nav a[href], aside a[href], [class*="side"] a[href], [class*="drawer"] a[href], [class*="menu"] a[href], .dropdown-menu a[href], [role="navigation"] a[href]'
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
          /tawtheeq|wahid|\/(login|logout|signout|sign-out|terms|profile|auth|password)/i.test(resolved.href) ||
          /توثيق|واحد|خروج|تسجيل|تغيير|الشروط|كلمة المرور|logout/i.test(text)
        ) {
          continue;
        }
        const key = `${resolved.origin}${resolved.pathname}${resolved.search}${resolved.hash}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ rawHref, fullUrl: resolved.href, text });
      }
      return out;
    }, BASE_URL);

    const queuedKeys = new Set(links.map((l) => l.fullUrl));
    console.log(`[AUTO] Discovered ${links.length} internal sections on ${BASE_URL}.`);
    for (let idx = 0; idx < links.length && idx < 60; idx++) {
      const { rawHref, fullUrl, text } = links[idx];
      if (visitedHtmlPages.has(fullUrl)) continue;
      try {
        console.log(`[AUTO] Opening ${text || rawHref} (${fullUrl})`);
        if (PORTAL === 'pros') {
          await page.goto(fullUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
          await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
          await page.waitForTimeout(1200);
        } else {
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
        }
        // Safety guard: if an in-app route redirected outside BASE_URL (e.g. to tawtheeq), go right back
        if (!page.url().startsWith(BASE_URL)) {
          console.warn(`[GUARD] Left ${BASE_URL} (${page.url()}); returning to ${BASE_URL}...`);
          await page.goto(`${BASE_URL}${CFG.homePath}`, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
          await page.waitForTimeout(1500);
          continue;
        }
        if (PORTAL === 'pros') {
          const subTabs = await crawlSectionWithPagination(text || rawHref);
          for (const st of subTabs) {
            if (st.fullUrl && !queuedKeys.has(st.fullUrl) && !visitedHtmlPages.has(st.fullUrl) && links.length < 60) {
              queuedKeys.add(st.fullUrl);
              links.push(st);
            }
          }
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
        const origin = new URL(url).origin;
        const extra = extraHeadersByOrigin.get(origin) || {};
        const headers = {
          Accept: 'application/json, text/plain, */*',
          Origin: BASE_URL,
          Referer: `${BASE_URL}/`,
          'X-Requested-With': 'XMLHttpRequest',
          ...extra,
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
      if (info.isOffset) {
        const effSize = useSize ? PAGE_SIZE : 25;
        pu.searchParams.set('start', String(i * effSize));
        pu.searchParams.set('length', String(effSize));
        pu.searchParams.set('draw', String(i + 1));
      } else {
        pu.searchParams.set(info.pageParam, String(info.firstPage + i));
        if (useSize) pu.searchParams.set(info.sizeParam, String(PAGE_SIZE));
      }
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
      harvestContractIdsFromJson(pagedUrl, res.json);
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

  // ---------- Phase D: Musaned Pros HTML table normalization & contract bill enrichment ----------
  let enrichedBillsCount = 0;
  if (PORTAL === 'pros') {
    const pickField = (fields, pattern) => {
      for (const [k, v] of Object.entries(fields || {})) {
        if (pattern.test(k) && v && !/^(عرض|تفاصيل|إجراء|view|details|actions?|-+|—+)$/i.test(String(v).trim())) {
          return String(v).trim();
        }
      }
      return '';
    };
    const parseMoney = (val) => {
      if (!val) return 0;
      const cleaned = String(val).replace(/[^\d.]/g, '');
      const n = Number(cleaned);
      return Number.isFinite(n) && n > 0 ? n : 0;
    };

    const htmlContractsById = new Map();
    const htmlClients = new Map();
    const htmlCvs = new Map();
    const htmlOffices = new Map();
    const htmlComplaints = new Map();
    const htmlRefunds = new Map();
    const htmlTransfers = new Map();

    for (let idx = 0; idx < harvestedHtmlRows.length; idx++) {
      const r = harvestedHtmlRows[idx];
      const f = r.fields || {};
      const ctxText = `${r.sectionPath || ''} ${r.sectionTitle || ''} ${(r.headers || []).join(' ')}`;

      let linkContractId = '';
      for (const href of r.links || []) {
        const m = href.match(/\/(?:office\/)?contracts(?:\/bill|\/show|\/view|\/details)?\/(\d{5,12})(?:[/?#]|$)/i);
        if (m) {
          linkContractId = m[1];
          break;
        }
      }
      const rawIdCell =
        pickField(f, /رقم العقد|رقم الطلب|رقم التذكرة|رقم الشكوى|رقم الاسترداد|contract|request|ticket|order|^#$|^م$/i) ||
        (r.cells && r.cells[0]) ||
        '';
      const idDigits = (String(rawIdCell).match(/\d{4,14}/) || [])[0] || '';
      const contractId = linkContractId || (/^\d{5,12}$/.test(idDigits) ? idDigits : '');
      if (contractId && /contract|عقد|عقود|bill|فواتير|استرداد|refund|cancel|إلغاء/i.test(ctxText)) {
        noteContractId(contractId);
      }

      const clientName = pickField(f, /صاحب العمل|اسم العميل|العميل|الكفيل|مقدم الطلب|employer|client|customer|sponsor/i);
      const clientNationalId = (
        pickField(f, /رقم الهوية|هوية|الإقامة|national\s*id|id\s*number/i).match(/\b[12]\d{9}\b/) || []
      )[0] || '';
      const clientPhone = (
        pickField(f, /الجوال|الهاتف|رقم التواصل|mobile|phone/i).match(/(?:\+?966|05)\d{8,9}/) || []
      )[0] || '';
      const workerName = pickField(f, /اسم العامل|العاملة|العامل|المرشح|worker|candidate|laborer|maid/i);
      const passportNumber = pickField(f, /رقم الجواز|الجواز|passport/i);
      const nationality = pickField(f, /الجنسية|الدولة|nationality|country/i);
      const occupation = pickField(f, /المهنة|الوظيفة|occupation|profession|career|job/i);
      const externalOffice = pickField(f, /المكتب الخارجي|الوكالة|مكتب الإرسال|agency|external\s*office|partner/i);
      const visaNumber = pickField(f, /التأشيرة|رقم التأشيرة|رقم المتابعة|visa|followup/i);
      const amount = parseMoney(pickField(f, /المبلغ|التكلفة|القيمة|السعر|الإجمالي|الرسوم|amount|total|price|cost|fee/i));
      const salary = parseMoney(pickField(f, /الراتب|الأجر|salary|wage/i));
      const status = pickField(f, /الحالة|حالة|status|stage/i);
      const createdAt = pickField(f, /تاريخ|الإنشاء|الإصدار|date|created/i);
      const rowKey = contractId || idDigits || `${r.sectionPath || 'row'}-${idx + 1}`;

      if (/refund|cancel|استرداد|إلغاء/i.test(ctxText)) {
        htmlRefunds.set(rowKey, {
          id: idDigits || rowKey,
          contract_id: contractId || idDigits || rowKey,
          employer_name: clientName || 'عميل مساند',
          reason: pickField(f, /السبب|التفاصيل|reason|type/i) || (/cancel|إلغاء/i.test(ctxText) ? 'طلب إلغاء عقد (مساند)' : 'استرداد مساند'),
          amount,
          status: status || 'بانتظار التحويل',
          created_at: createdAt || undefined,
          html_fields: f,
        });
        continue;
      }

      if (/complaint|ticket|dispute|شكو|شكاو|تذاكر|نزاع/i.test(ctxText)) {
        htmlComplaints.set(rowKey, {
          ticketNumber: idDigits || rowKey,
          contract_id: contractId || undefined,
          client_name: clientName || 'عميل مساند',
          client_phone: clientPhone || undefined,
          subject: pickField(f, /الموضوع|النوع|العنوان|التفاصيل|السبب|subject|title|type|description/i) || `شكوى مساند #${rowKey}`,
          status: status || 'مفتوحة',
          created_at: createdAt || undefined,
          html_fields: f,
        });
        continue;
      }

      if (/transfer|sponsorship|نقل\s*الخدم|نقل\s*الكفال/i.test(ctxText)) {
        htmlTransfers.set(rowKey, {
          id: idDigits || rowKey,
          orderNumber: idDigits || rowKey,
          workerName: workerName || 'عامل مساند',
          iqamaNumber: clientNationalId || passportNumber || pickField(f, /إقامة|حدود|iqama|border/i),
          previousSponsor: pickField(f, /الحالي|السابق|current|previous|old/i) || clientName,
          newSponsor: pickField(f, /الجديد|new/i),
          feeAmount: amount,
          status: status || 'قيد الإجراء',
          createdAt: createdAt || undefined,
          html_fields: f,
        });
        continue;
      }

      if (/agenc|epro|external|partner|مكاتب\s*خارج|وكالات|مكتب\s*خارجي/i.test(ctxText) && !contractId) {
        const officeName = externalOffice || pickField(f, /الاسم|المكتب|الوكالة|name|office/i);
        if (officeName) {
          htmlOffices.set(officeName, {
            id: idDigits || officeName,
            name: officeName,
            licenseNo: pickField(f, /ترخيص|كود|license|code/i) || idDigits || officeName,
            country: { nameAr: nationality },
            contactNumber1: clientPhone,
            email: pickField(f, /بريد|إيميل|email/i),
            active: !/غير نشط|موقوف|inactive|suspended/i.test(status),
          });
          continue;
        }
      }

      if (/laborer|worker|cv|hrpool|candidate|سير|عمالة|مرشح/i.test(ctxText) && !contractId) {
        const cvKey = passportNumber || idDigits || workerName;
        if (cvKey) {
          htmlCvs.set(cvKey, {
            id: cvKey,
            name: workerName || `مرشح ${cvKey}`,
            passportNumber,
            country: { nameAr: nationality },
            career: { nameAr: occupation || 'عاملة منزلية' },
            salary: salary || undefined,
            epro: externalOffice ? { name: externalOffice } : undefined,
            status: status || 'متاح',
          });
          continue;
        }
      }

      if (/employer|client|customer|عملاء|أصحاب\s*العمل/i.test(ctxText) && !contractId) {
        const cliKey = clientNationalId || clientPhone || clientName || rowKey;
        if (clientName) {
          htmlClients.set(cliKey, {
            id: cliKey,
            nationalId: clientNationalId,
            firstNameAr: clientName,
            mobileNumber: clientPhone,
            city: { nameAr: pickField(f, /المدينة|المنطقة|city|region/i) || 'الرياض' },
          });
          continue;
        }
      }

      if (contractId || /contract|request|offer|order|عقود|عقد|طلبات|عروض/i.test(ctxText)) {
        const cKey = contractId || rowKey;
        const prev = htmlContractsById.get(cKey) || {};
        htmlContractsById.set(cKey, {
          ...prev,
          id: cKey,
          pro_id: prev.pro_id || COMPANY_ID,
          id_number: clientNationalId || prev.id_number || undefined,
          client_name: clientName || prev.client_name || undefined,
          client_phone: clientPhone || prev.client_phone || undefined,
          worker_name: workerName || prev.worker_name || undefined,
          worker_passport: passportNumber || prev.worker_passport || undefined,
          nationality: nationality || prev.nationality || undefined,
          occupation: occupation || prev.occupation || undefined,
          external_office: externalOffice || prev.external_office || undefined,
          visa_number: visaNumber || prev.visa_number || undefined,
          amount: amount || prev.amount || undefined,
          worker_salary: salary || prev.worker_salary || undefined,
          status: status || prev.status || 'قيد المتابعة',
          created_at: createdAt || prev.created_at || undefined,
          html_fields: { ...(prev.html_fields || {}), ...f },
        });
        if (clientName && !/^عميل مساند$/i.test(clientName)) {
          const cliKey = clientNationalId || clientPhone || clientName;
          if (!htmlClients.has(cliKey)) {
            htmlClients.set(cliKey, {
              id: cliKey,
              nationalId: clientNationalId,
              firstNameAr: clientName,
              mobileNumber: clientPhone,
              city: { nameAr: pickField(f, /المدينة|المنطقة|city|region/i) || 'الرياض' },
            });
          }
        }
      }
    }

    // Also map laborer-interview API rows into CVs so candidate interviews distribute into ERP CVs
    for (const item of captured.other) {
      if (!String(item.url || '').includes('laborer-interview.musaned.com.sa')) continue;
      const list = readListBody(item.body, PAGE_SIZE);
      for (const r of list?.rows || []) {
        const key = String(r?.passport_number || r?.laborer_passport || r?.id || '').trim();
        const wName = String(r?.laborer_name || r?.worker_name || r?.name || '').trim();
        if (!key || !wName || htmlCvs.has(key)) continue;
        htmlCvs.set(key, {
          id: key,
          name: wName,
          passportNumber: String(r?.passport_number || r?.laborer_passport || '').trim(),
          country: { nameAr: String(r?.nationality?.name_ar || r?.nationality_name || r?.nationality || '').trim() },
          career: { nameAr: String(r?.occupation?.name_ar || r?.occupation_name || 'عاملة منزلية').trim() },
          status: String(r?.status || 'مقابلة مساند').trim(),
        });
      }
    }

    // Enrich all discovered numeric contract IDs via econtracting contracts/bill/{id}
    const billTemplate = 'https://econtracting.musaned.com.sa/api/office/contracts/bill/{id}?expand[]=bill&expand[]=offer.contractRequest';
    const allContractIds = Array.from(discoveredContractIds);
    const idsToEnrich = DETAILS_LIMIT > 0 ? allContractIds.slice(0, DETAILS_LIMIT) : allContractIds;
    const enrichedContractIdSet = new Set(capturedBillContractIds);

    if (wantsDetails('contract') && idsToEnrich.length > 0) {
      console.log(`\n[PROS BILLS] Enriching ${idsToEnrich.length} discovered contract(s) via econtracting bill API...`);
      let cursor = 0;
      let done = 0;
      const enrichWorker = async () => {
        while (cursor < idsToEnrich.length && !budgetExhausted) {
          const cid = idsToEnrich[cursor++];
          const htmlHint = htmlContractsById.get(cid);
          if (capturedBillContractIds.has(cid)) {
            done += 1;
            continue;
          }
          const sig = htmlHint?.status || '';
          const cacheKey = `/api/office/contracts/bill|${cid}|${billTemplate}|${sig}`;
          let rec = !FULL_SCAN ? detailsCache.get(cacheKey) : undefined;
          if (!rec) {
            const billUrl = billTemplate.replace('{id}', encodeURIComponent(cid));
            const res = await apiGet(billUrl);
            if (res.ok && res.json && typeof res.json === 'object') {
              rec = { listPath: '/api/office/contracts/bill', id: cid, template: billTemplate, sig, url: billUrl, body: res.json };
              detailsCache.set(cacheKey, rec);
              detailsStream.write(`${JSON.stringify(rec)}\n`);
            }
            await pace();
          }
          if (rec && rec.body && typeof rec.body === 'object') {
            const cloned = JSON.parse(JSON.stringify(rec.body));
            if (htmlHint && cloned.contract && typeof cloned.contract === 'object') {
              for (const k of ['client_name', 'client_phone', 'worker_name', 'worker_passport', 'nationality', 'occupation', 'external_office', 'visa_number']) {
                if (htmlHint[k] && !cloned.contract[k]) cloned.contract[k] = htmlHint[k];
              }
            }
            captured.contracts.push({
              url: rec.url || billTemplate.replace('{id}', cid),
              status: 200,
              capturedAt: new Date().toISOString(),
              body: cloned,
            });
            enrichedContractIdSet.add(cid);
            enrichedBillsCount += 1;
            // Also record client from enriched contract if present
            const cObj = cloned.contract || cloned;
            const cNatId = String(cObj.id_number || cObj?.offer?.contract_request?.id_number || '').trim();
            const cEmail = String(cObj?.offer?.contract_request?.email || '').trim();
            const cName = String(cObj.client_name || cObj?.user?.name || '').trim();
            if (cNatId || cName) {
              const cliKey = cNatId || cName;
              const prevCli = htmlClients.get(cliKey) || {};
              htmlClients.set(cliKey, {
                id: cliKey,
                nationalId: cNatId || prevCli.nationalId || '',
                firstNameAr: cName || prevCli.firstNameAr || `عميل مساند ${cNatId}`,
                mobileNumber: String(cObj.client_phone || prevCli.mobileNumber || ''),
                email: cEmail || prevCli.email || undefined,
                city: prevCli.city || { nameAr: 'الرياض' },
              });
            }
          }
          done += 1;
          if (done % 10 === 0 || done === idsToEnrich.length) {
            process.stdout.write(`\r[PROS BILLS] ${done}/${idsToEnrich.length} checked (enriched: ${enrichedBillsCount})   `);
          }
        }
      };
      await Promise.all(Array.from({ length: CONCURRENCY }, enrichWorker));
      process.stdout.write('\n');
    }

    // Merge HTML hints onto any contract bills that were already observed live during navigation
    for (const item of captured.contracts) {
      const m = String(item.url || '').match(/\/contracts\/bill\/(\d{5,12})/i);
      if (m && htmlContractsById.has(m[1]) && item.body?.contract && typeof item.body.contract === 'object') {
        const hint = htmlContractsById.get(m[1]);
        for (const k of ['client_name', 'client_phone', 'worker_name', 'worker_passport', 'nationality', 'occupation', 'external_office', 'visa_number']) {
          if (hint[k] && !item.body.contract[k]) item.body.contract[k] = hint[k];
        }
      }
    }

    // Emit any remaining HTML contracts/requests that did not have a /contracts/bill/{id} response
    const remainingHtmlContracts = [];
    for (const [cid, hRow] of htmlContractsById.entries()) {
      if (!enrichedContractIdSet.has(cid)) remainingHtmlContracts.push(hRow);
    }
    if (remainingHtmlContracts.length > 0) {
      captured.contracts.push({
        url: 'https://econtracting.musaned.com.sa/api/office/contracts?source=pros_html',
        status: 200,
        capturedAt: new Date().toISOString(),
        body: { data: remainingHtmlContracts },
      });
    }
    if (htmlClients.size > 0) {
      captured.other.push({
        url: 'https://pros.musaned.com.sa/api/search/employers?source=pros_html',
        status: 200,
        capturedAt: new Date().toISOString(),
        body: { content: Array.from(htmlClients.values()) },
      });
    }
    if (htmlCvs.size > 0) {
      captured.other.push({
        url: 'https://pros.musaned.com.sa/api/search/hrpool?source=pros_html',
        status: 200,
        capturedAt: new Date().toISOString(),
        body: { content: Array.from(htmlCvs.values()) },
      });
    }
    if (htmlOffices.size > 0) {
      captured.other.push({
        url: 'https://pros.musaned.com.sa/api/organizations/epro?source=pros_html',
        status: 200,
        capturedAt: new Date().toISOString(),
        body: { content: Array.from(htmlOffices.values()) },
      });
    }
    if (htmlComplaints.size > 0) {
      captured.complaints.push({
        url: 'https://pros.musaned.com.sa/api/complaints?source=pros_html',
        status: 200,
        capturedAt: new Date().toISOString(),
        body: { data: Array.from(htmlComplaints.values()) },
      });
    }
    if (htmlRefunds.size > 0) {
      captured.refunds.push({
        url: 'https://pros.musaned.com.sa/api/refunds?source=pros_html',
        status: 200,
        capturedAt: new Date().toISOString(),
        body: { data: Array.from(htmlRefunds.values()) },
      });
    }
    if (htmlTransfers.size > 0) {
      captured.transfers.push({
        url: 'https://pros.musaned.com.sa/api/transfer/contracts?source=pros_html',
        status: 200,
        capturedAt: new Date().toISOString(),
        body: { data: Array.from(htmlTransfers.values()) },
      });
    }
  }

  detailsStream.end();

  const outFile = path.join(OUTPUT_DIR, `musaned-${PORTAL}-${COMPANY_ID}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  const listsSummary = {};
  for (const { origin, path: p, rows } of listRows.values()) listsSummary[`${origin}${p}`] = rows.length;
  const summary = {
    portal: PORTAL,
    lists: listsSummary,
    htmlRowsHarvested: harvestedHtmlRows.length,
    discoveredContractIds: discoveredContractIds.size,
    enrichedContractBills: enrichedBillsCount,
    details: detailItems.length,
    contractsCaptured: captured.contracts.length,
    refundsCaptured: captured.refunds.length,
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
    await erp.bringToFront().catch(() => {});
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
