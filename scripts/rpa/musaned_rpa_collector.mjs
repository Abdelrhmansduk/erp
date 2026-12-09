/**
 * Musaned Full-System RPA Collector (Playwright Persistent Session)
 * =================================================================
 * Pulls all 3 recruitment packages in order from an authenticated Musaned
 * browser session (human operator completes Nafath / OTP / CAPTCHA once):
 *   Package 1: Contracts, Visas, Clients & Payments
 *   Package 2: Country Follow-up, Medical, Visa Stamping & Arrivals
 *   Package 3: Complaints, Refunds & Sponsorship Transfers
 *
 * Usage:
 *   npm install playwright --no-save
 *   node scripts/rpa/musaned_rpa_collector.mjs --company SAF
 *
 * Environment variables (optional):
 *   MUSANED_BASE_URL       Default: https://www.musaned.com.sa
 *   ERP_GATEWAY_URL        Optional ERP / Supabase ingestion endpoint
 *   ERP_AUTH_TOKEN         Optional Bearer JWT for pushing directly to ERP
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';

const args = process.argv.slice(2);
const getArg = (flag, fallback) => {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
};

if (args.includes('--help')) {
  console.log(`
Musaned RPA Collector (Ordered 3-Package Pull)
Options:
  --company <CODE>   Company code (SAF, WAS, MAR, etc.) [default: SAF]
  --headless         Run headless after session is already authenticated
  --help             Show this help message
`);
  process.exit(0);
}

const COMPANY_ID = getArg('--company', 'SAF').toUpperCase();
const HEADLESS = args.includes('--headless');
const BASE_URL = (process.env.MUSANED_BASE_URL || 'https://www.musaned.com.sa').replace(/\/+$/, '');
const PROFILE_DIR = path.resolve(process.cwd(), 'scripts/rpa/profiles', COMPANY_ID);
const OUTPUT_DIR = path.resolve(process.cwd(), 'scripts/rpa/output');

const PACKAGES_IN_ORDER = [
  {
    packageNo: 1,
    resource: 'contracts',
    titleAr: 'الحزمة 1: العقود والتأشيرات والعملاء والمدفوعات',
    portalPath: '/establishment/contracts',
    apiHints: ['contract', 'visa', 'payment'],
  },
  {
    packageNo: 2,
    resource: 'followup',
    titleAr: 'الحزمة 2: متابعة الدول والفحص الطبي والتفييز والوصول',
    portalPath: '/establishment/orders',
    apiHints: ['order', 'followup', 'arrival', 'medical'],
  },
  {
    packageNo: 3,
    resource: 'complaints',
    titleAr: 'الحزمة 3أ: الشكاوى والنزاعات',
    portalPath: '/establishment/complaints',
    apiHints: ['complaint', 'dispute', 'ticket'],
  },
  {
    packageNo: 3,
    resource: 'refunds',
    titleAr: 'الحزمة 3ب: الإلغاءات والاستردادات المالية',
    portalPath: '/establishment/refunds',
    apiHints: ['refund', 'cancel'],
  },
  {
    packageNo: 3,
    resource: 'transfers',
    titleAr: 'الحزمة 3ج: نقل الخدمات والكفالات',
    portalPath: '/establishment/transfers',
    apiHints: ['transfer', 'sponsorship'],
  },
];

function waitForEnter(promptText) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(promptText, () => {
      rl.close();
      resolve();
    });
  });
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

  const context = await playwright.chromium.launchPersistentContext(PROFILE_DIR, {
    headless: HEADLESS,
    acceptDownloads: true,
    viewport: { width: 1366, height: 900 },
  });

  const page = context.pages()[0] || (await context.newPage());
  console.log(`[INFO] Opening Musaned portal for company ${COMPANY_ID}: ${BASE_URL}`);
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });

  if (!HEADLESS) {
    await waitForEnter(
      '\n[ACTION REQUIRED] Complete Nafath / OTP / CAPTCHA login in the browser window, then press ENTER here to start ordered collection...\n'
    );
  }

  const collected = {
    companyId: COMPANY_ID,
    collectedAt: new Date().toISOString(),
    packages: {},
  };

  for (const step of PACKAGES_IN_ORDER) {
    console.log(`\n[STEP] ${step.titleAr} (${step.resource})`);
    const capturedJson = [];

    const onResponse = async (res) => {
      const url = res.url().toLowerCase();
      const ct = (res.headers()['content-type'] || '').toLowerCase();
      if (!ct.includes('application/json')) return;
      if (!step.apiHints.some((hint) => url.includes(hint))) return;
      try {
        const body = await res.json();
        capturedJson.push({ url: res.url(), status: res.status(), body });
      } catch {
        // Ignore non-JSON or empty bodies
      }
    };

    page.on('response', onResponse);
    try {
      await page.goto(`${BASE_URL}${step.portalPath}`, {
        waitUntil: 'networkidle',
        timeout: 45000,
      });
      await page.waitForTimeout(2500);
    } catch (err) {
      console.warn(`[WARN] Navigation timeout or error on ${step.portalPath}: ${err.message}`);
    } finally {
      page.off('response', onResponse);
    }

    collected.packages[step.resource] = {
      packageNo: step.packageNo,
      portalPath: step.portalPath,
      capturedResponsesCount: capturedJson.length,
      responses: capturedJson,
    };
    console.log(`[DONE] Captured ${capturedJson.length} JSON response(s) for ${step.resource}.`);
  }

  const outFile = path.join(
    OUTPUT_DIR,
    `musaned-${COMPANY_ID}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
  );
  await fs.writeFile(outFile, JSON.stringify(collected, null, 2), 'utf8');
  console.log(`\n[SUCCESS] Saved ordered collection output to: ${outFile}`);

  await context.close();
}

run().catch((err) => {
  console.error('[FATAL]', err);
  process.exit(1);
});
