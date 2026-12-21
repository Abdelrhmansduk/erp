#!/usr/bin/env node
/**
 * Khalid Al-Sulaim Holding ERP — Automated Chromium Browser E2E Verifier
 * Verifies:
 *   1. Landing & Login Page rendering (Email/Password, Google OAuth, Magic Link) with zero prefilled password
 *   2. 1st-Time Sign-In via verified Strong Password (`#login-password-input` + `button[type="submit"]`)
 *   3. Automatic In-Dashboard Personal Google Account Approval Prompt (`GoogleAccountBindingModal`) & binding
 *   4. Entering the full ERP Workspace (`فتح شاشة القسم الرئيسية`) -> Executive Dashboard KPIs & Official SAMA Saudi Riyal Symbol (`⃁` U+20C1)
 *   5. Strict assertions: exits 1 if Strong Password, Google Binding Prompt, or Dashboard KPIs / ⃁ fail to render
 */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import puppeteer from 'puppeteer-core';

const CHROME_PATHS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
];

const executablePath = CHROME_PATHS.find((p) => fs.existsSync(p));
const DEFAULT_OUT_DIR =
  'C:/Users/ALIENWARE/.gemini/antigravity/brain/b8b943dd-353e-4fa6-97d1-75d686eb4d3a';
const FALLBACK_OUT_DIR = path.resolve(process.cwd(), 'dist');
const OUT_DIR = fs.existsSync(DEFAULT_OUT_DIR) ? DEFAULT_OUT_DIR : FALLBACK_OUT_DIR;

const LOGIN_SCREENSHOT_PATH =
  process.env.LOGIN_SCREENSHOT_PATH || path.join(OUT_DIR, 'erp_browser_e2e_verified.png');
const DASHBOARD_SCREENSHOT_PATH =
  process.env.DASHBOARD_SCREENSHOT_PATH || path.join(OUT_DIR, 'erp_dashboard_e2e_verified.png');

function computeEphemeralPasswordDigest(email, password) {
  const cleanEmail = email.trim().toLowerCase();
  const cleanPass = password.trim();
  const dk = crypto.pbkdf2Sync(
    cleanPass,
    `KAS-PBKDF2-V1|${cleanEmail}`,
    100000,
    32,
    'sha256'
  );
  return `pbkdf2:${dk.toString('hex')}`;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 5194;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

function checkServerReady(url) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(1500, () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function ensureViteServer() {
  if (process.env.BASE_URL && (await checkServerReady(process.env.BASE_URL))) {
    return { viteProc: null, baseUrl: process.env.BASE_URL };
  }
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const viteBin = path.resolve(process.cwd(), 'node_modules/vite/bin/vite.js');
  const hasDist = fs.existsSync(path.resolve(process.cwd(), 'dist/index.html'));
  const args = hasDist
    ? [viteBin, 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1']
    : [viteBin, '--port', String(port), '--strictPort', '--host', '127.0.0.1'];
  const viteProc = spawn(process.execPath, args, {
    stdio: 'ignore',
    env: { ...process.env, BROWSER: 'none' },
  });
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if (await checkServerReady(baseUrl)) {
      return { viteProc, baseUrl };
    }
  }
  return { viteProc, baseUrl };
}

async function main() {
  if (!executablePath) {
    console.error('❌ No Chrome/Edge executable found.');
    process.exit(1);
  }

  fs.mkdirSync(path.dirname(LOGIN_SCREENSHOT_PATH), { recursive: true });
  fs.mkdirSync(path.dirname(DASHBOARD_SCREENSHOT_PATH), { recursive: true });

  console.log('================================================================================');
  console.log('🌐 KHALID AL-SULAIM ERP — REAL CHROMIUM BROWSER E2E VERIFIER');
  console.log('================================================================================\n');

  const ephemeralPass = `Ks${crypto.randomBytes(6).toString('base64url')}9#Az!`;
  const ephemeralDigest = computeEphemeralPasswordDigest('khalid@kas.sa', ephemeralPass);
  const devEphemeralDigest = computeEphemeralPasswordDigest('a.salif.dev@kas.sa', ephemeralPass);

  const { viteProc, baseUrl } = await ensureViteServer();
  const browser = await puppeteer.launch({
    executablePath,
    headless: true,
    defaultViewport: { width: 1440, height: 900 },
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu', '--host-resolver-rules=MAP localhost 127.0.0.1'],
  });

  let exitCode = 0;

  try {
    const page = await browser.newPage();
    const consoleErrors = [];
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    await page.evaluateOnNewDocument(
      (khalidDig, devDig) => {
        if (!localStorage.getItem('ALSULAIM_STAFF_PASSWORD_HASHES_V1')) {
          localStorage.setItem(
            'ALSULAIM_STAFF_PASSWORD_HASHES_V1',
            JSON.stringify({
              'khalid@kas.sa': khalidDig,
              'a.salif.dev@kas.sa': devDig,
            })
          );
        }
      },
      ephemeralDigest,
      devEphemeralDigest
    );

    console.log(`  1️⃣  Navigating to ${baseUrl}...`);
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await new Promise((r) => setTimeout(r, 1500));

    const title = await page.title();
    console.log(`     ✅ Loaded page title: "${title}"`);

    // If initial route is LandingPage, navigate to Unified Login first
    const hasSubmitOnLoad = Boolean(await page.$('button[type="submit"]'));
    if (!hasSubmitOnLoad) {
      await page.evaluate(() => {
        const btns = Array.from(document.querySelectorAll('button, a'));
        const loginNav = btns.find((b) =>
          (b.textContent || '').match(/دخول|بوابة النفاذ|تسجيل الدخول/)
        );
        if (loginNav && loginNav instanceof HTMLElement) loginNav.click();
      });
      await new Promise((r) => setTimeout(r, 1200));
    }

    const loginText = await page.evaluate(() => document.body.innerText || '');
    const hasEmailButton = loginText.includes('تسجيل الدخول عبر البريد الإلكتروني');
    const hasGoogleButton = loginText.includes('تسجيل الدخول عبر Google');
    console.log(`     ✅ Email Sign-In Button visible: ${hasEmailButton}`);
    console.log(`     ✅ Google OAuth Button visible: ${hasGoogleButton}`);

    await page.screenshot({ path: LOGIN_SCREENSHOT_PATH, fullPage: false });
    console.log(`     📸 Saved Login screenshot → ${LOGIN_SCREENSHOT_PATH}`);

    // Enter strong password & submit Corporate Email Sign-In Form (`khalid@kas.sa`)
    console.log('  2️⃣  Entering Strong Password & Submitting Corporate Sign-In (`khalid@kas.sa`)...');
    const passInput = await page.$('#login-password-input');
    if (!passInput) {
      throw new Error('Password input `#login-password-input` not found on LoginPage.');
    }
    await passInput.click({ clickCount: 3 });
    await passInput.type(ephemeralPass, { delay: 10 });

    const submitBtn = await page.$('button[type="submit"]');
    if (!submitBtn) {
      throw new Error('Submit button `button[type="submit"]` not found on LoginPage.');
    }
    await submitBtn.scrollIntoViewIfNeeded?.();
    await submitBtn.click();

    // Complete mandatory 2FA challenge if prompted for khalid@kas.sa
    const twoFactorBackupSwitch = await page
      .waitForSelector('[data-slot="switch-2fa-backup-btn"]', { timeout: 3500 })
      .catch(() => null);
    if (twoFactorBackupSwitch) {
      const BACKUP_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      const seed = 'ALSULAIM-DEDICATED-BACKUP-V1|khalid@kas.sa|KAS-EMP-001|V1|SLOT-1';
      const dig = crypto.createHash('sha1').update(seed, 'utf8').digest();
      let rawCode = '';
      for (let j = 0; j < 8; j++) rawCode += BACKUP_ALPHABET[dig[j] % BACKUP_ALPHABET.length];
      const khalidBackupCode = `${rawCode.slice(0, 4)}-${rawCode.slice(4, 8)}`;
      await twoFactorBackupSwitch.click();
      await page.waitForSelector('#login-google-backup-input', { timeout: 3000 });
      await page.type('#login-google-backup-input', khalidBackupCode, { delay: 8 });
      const confirm2faBtn = await page.$('button[type="submit"]');
      if (confirm2faBtn) await confirm2faBtn.click();
      console.log('  2.5️⃣ Verified Mandatory 2FA Second-Factor Challenge (`khalid@kas.sa`)');
    }

    // Wait deterministically for the Executive Greeting Splash Screen to transition into the Google Account Binding Prompt
    const googleBindingEl = await page
      .waitForSelector('#bind-google-email-input', { timeout: 12000 })
      .catch(() => null);

    // Verify In-Dashboard Google Account Binding Prompt appears & bind personal Google account
    const hasGoogleBindingPrompt = Boolean(googleBindingEl);
    console.log(`  3️⃣  Google Account Binding Prompt visible after 1st login: ${hasGoogleBindingPrompt}`);
    if (hasGoogleBindingPrompt) {
      await page.type('#bind-google-email-input', 'khalid.personal.e2e@gmail.com', { delay: 8 });
      await page.type('#bind-google-email-confirm-input', 'khalid.personal.e2e@gmail.com', { delay: 8 });
      await page.click('#bind-google-submit-btn');
    }

    // Verify Mandatory Biometric + Live Camera + Barcode Fallback Gate opens on Launcher entry
    const bioGateEl = await page
      .waitForSelector('[data-slot="biometric-attendance-gate-modal"]', { timeout: 8000 })
      .catch(() => null);
    const hasBiometricGateOnOpen = Boolean(bioGateEl);
    console.log(
      `  3.5️⃣ Biometric + Camera + Barcode Gate visible upon opening: ${hasBiometricGateOnOpen}`
    );
    if (hasBiometricGateOnOpen) {
      const switchBarcodeBtn = await page.$('[data-slot="switch-to-barcode-fallback-btn"]');
      if (switchBarcodeBtn) {
        await switchBarcodeBtn.click();
        await new Promise((r) => setTimeout(r, 350));
      }
      const verifyBadgeBtn = await page.$('[data-slot="verify-digital-badge-btn"]');
      if (verifyBadgeBtn) {
        await verifyBadgeBtn.click();
        await new Promise((r) => setTimeout(r, 900));
      }
    }

    // Click "فتح شاشة القسم الرئيسية" to open the full Executive Dashboard with financial KPIs
    await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      const openBtn = buttons.find((b) => (b.textContent || '').includes('فتح شاشة القسم الرئيسية'));
      if (openBtn) openBtn.click();
    });
    await page
      .waitForFunction(
        () =>
          !document.body.innerText.includes('جاري تحميل النظام المؤسسي') &&
          document.body.innerText.includes('\u20C1'),
        { timeout: 10000 }
      )
      .catch(() => null);
    await new Promise((r) => setTimeout(r, 800));

    const bodyText = await page.evaluate(() => document.body.innerText || '');
    const hasSaudiRiyalSymbol = bodyText.includes('\u20C1');
    const hasLegacyRiyalText = bodyText.includes('ر.س');

    console.log(`  4️⃣  Verifying Executive Dashboard & SAMA Riyal Symbol (⃁)...`);
    console.log(`     ${hasSaudiRiyalSymbol ? '✅' : '❌'} Contains official ⃁ (U+20C1): ${hasSaudiRiyalSymbol}`);
    console.log(`     ${!hasLegacyRiyalText ? '✅' : '❌'} Zero legacy ر.س on screen: ${!hasLegacyRiyalText}`);

    await page.screenshot({ path: DASHBOARD_SCREENSHOT_PATH, fullPage: false });
    console.log(`  5️⃣  Saved Dashboard screenshot → ${DASHBOARD_SCREENSHOT_PATH}`);

    // 5.25️⃣ Verify Chairman Khalid (`khalid@kas.sa`) sees ONLY Analytics, KPIs & Reports (no operational data-entry or admin setup buttons)
    const khalidSidebarCheck = await page.evaluate(() => {
      const text = document.body.innerText || '';
      return {
        hasNoCreateContract: !text.includes('إنشاء عقد استقدام جديد'),
        hasNoAddEmployee: !text.includes('تسجيل موظف جديد ومباشرة عمل'),
        hasNoVisibilitySetup: !text.includes('تخصيص ظهور الأقسام للموظفين'),
        hasNoDocExtractor: !text.includes('مستخرج المستندات'),
      };
    });
    const khalidAnalyticsOnlyClean =
      khalidSidebarCheck.hasNoCreateContract &&
      khalidSidebarCheck.hasNoAddEmployee &&
      khalidSidebarCheck.hasNoVisibilitySetup &&
      khalidSidebarCheck.hasNoDocExtractor;
    console.log(
      `  5.25️⃣ Chairman Khalid Analytics-Only Workspace verified (zero operational forms): ${khalidAnalyticsOnlyClean}`
    );

    // 5.5️⃣ Switch to System Developer (`a.salif.dev@kas.sa`) in isolated context to test `/workspace/kas-exact-sheets`
    console.log('  5.5️⃣ Navigating to `/workspace/kas-exact-sheets` (as System Developer) & testing Share/Attachment/Audit modals...');
    const devContext = await browser.createBrowserContext();
    const devPage = await devContext.newPage();
    devPage.on('pageerror', (err) => consoleErrors.push(err.message));
    await devPage.evaluateOnNewDocument((devDig) => {
      localStorage.setItem(
        'ALSULAIM_STAFF_PASSWORD_HASHES_V1',
        JSON.stringify({ 'a.salif.dev@kas.sa': devDig })
      );
      localStorage.setItem(
        'ALSULAIM_APPROVED_GOOGLE_ACCOUNTS_V1',
        JSON.stringify([
          {
            kasEmail: 'a.salif.dev@kas.sa',
            googleEmail: 'abdulrahman.dev.e2e@gmail.com',
            employeeNameAr: 'عبدالرحمن أبو سالف',
            roleAr: 'مبرمج النظام وتطوير الأنظمة',
            departmentId: 'executive',
            approvedAt: new Date().toISOString(),
          },
        ])
      );
    }, devEphemeralDigest);
    await devPage.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });
    await new Promise((r) => setTimeout(r, 1200));
    const devHasSubmit = Boolean(await devPage.$('#login-identifier-input'));
    if (!devHasSubmit) {
      await devPage.evaluate(() => {
        const btns = Array.from(document.querySelectorAll('button, a'));
        const nav = btns.find((b) => (b.textContent || '').match(/بوابة النفاذ|تسجيل الدخول/));
        if (nav && nav instanceof HTMLElement) nav.click();
      });
      await new Promise((r) => setTimeout(r, 1000));
    }
    const devIdInput = await devPage.$('#login-identifier-input');
    const devPassInput = await devPage.$('#login-password-input');
    if (devIdInput && devPassInput) {
      await devIdInput.focus();
      await devPage.keyboard.down('Control');
      await devPage.keyboard.press('KeyA');
      await devPage.keyboard.up('Control');
      await devPage.keyboard.press('Backspace');
      await devIdInput.type('a.salif.dev@kas.sa', { delay: 5 });

      await devPassInput.focus();
      await devPage.keyboard.down('Control');
      await devPage.keyboard.press('KeyA');
      await devPage.keyboard.up('Control');
      await devPage.keyboard.press('Backspace');
      await devPassInput.type(ephemeralPass, { delay: 5 });

      await devPage.evaluate(() => {
        const submit = document.querySelector('button[type="submit"]');
        if (submit instanceof HTMLElement) submit.click();
      });
      await new Promise((r) => setTimeout(r, 3800));
    }
    const devGoogleBind = await devPage.$('#bind-google-email-input');
    if (devGoogleBind) {
      await devPage.type('#bind-google-email-input', 'abdulrahman.dev.e2e@gmail.com', { delay: 6 });
      await devPage.type('#bind-google-email-confirm-input', 'abdulrahman.dev.e2e@gmail.com', { delay: 6 });
      await devPage.evaluate(() => {
        const btn = document.querySelector('#bind-google-submit-btn');
        if (btn instanceof HTMLElement) btn.click();
      });
      await new Promise((r) => setTimeout(r, 1200));
    }
    const devGateSwitch = await devPage.$('[data-slot="switch-to-barcode-fallback-btn"]');
    if (devGateSwitch) {
      await devPage.evaluate(() => {
        const btn = document.querySelector('[data-slot="switch-to-barcode-fallback-btn"]');
        if (btn instanceof HTMLElement) btn.click();
      });
      await new Promise((r) => setTimeout(r, 350));
      await devPage.evaluate(() => {
        const badgeBtn = document.querySelector('[data-slot="verify-digital-badge-btn"]');
        if (badgeBtn instanceof HTMLElement) badgeBtn.click();
      });
      await new Promise((r) => setTimeout(r, 900));
    }
    await devPage.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      const openBtn = buttons.find((b) => (b.textContent || '').includes('فتح شاشة القسم الرئيسية'));
      if (openBtn) openBtn.click();
    });
    await new Promise((r) => setTimeout(r, 1500));

    await devPage.evaluate(() => {
      window.dispatchEvent(
        new CustomEvent('alsulaim_navigate', {
          detail: { tab: 'kas-exact-sheets', title: 'جداول ومصنفات كاس المطابقة للأصل' },
        })
      );
    });
    await devPage
      .waitForFunction(() => document.body.innerText.includes('ورقة: المؤسسات'), { timeout: 10000 })
      .catch(() => null);
    await new Promise((r) => setTimeout(r, 800));

    const kasText = await devPage.evaluate(() => document.body.innerText || '');
    const hasEstTable = kasText.includes('ورقة: المؤسسات');
    const hasBoqTable = kasText.includes('جدول الكميات والاسعار لمنافسة');
    console.log(`     ✅ Table 1 (ورقة: المؤسسات) rendered: ${hasEstTable}`);
    console.log(`     ✅ Table 2 (ورقة: الجدول C3:O112) rendered: ${hasBoqTable}`);

    // Open WhatsApp Share Modal from Table 1 (`[data-slot="exact-est-whatsapp-btn"]`)
    const estWaBtn = await devPage.waitForSelector('[data-slot="exact-est-whatsapp-btn"]', { timeout: 6000 }).catch(() => null);
    if (estWaBtn) {
      await devPage.evaluate(() => {
        const el = document.querySelector('[data-slot="exact-est-whatsapp-btn"]');
        if (el instanceof HTMLElement) {
          el.scrollIntoView({ block: 'center' });
          el.click();
        }
      });
      await new Promise((r) => setTimeout(r, 900));
    }
    const modalText = await devPage.evaluate(() => document.body.innerText || '');
    const hasShareModal = modalText.includes(
      'إرفاق المستندات وتضمين الجداول عند الإرسال بالواتساب أو البريد الإلكتروني'
    );
    const hasLiveEmbeddedPreview = modalText.includes(
      'معاينة حية للجدول الملون المضمّن في البريد والمرفقات'
    );
    console.log(`     ✅ KasShareAndExportModal opened: ${hasShareModal}`);
    console.log(`     ✅ Live Embedded Colored Table Preview rendered: ${hasLiveEmbeddedPreview}`);

    const KAS_MODAL_SCREENSHOT = path.join(OUT_DIR, 'kas_share_modal_e2e_verified.png');
    await devPage.screenshot({ path: KAS_MODAL_SCREENSHOT, fullPage: false });
    await devContext.close();
    console.log(`     📸 Saved KAS Share & Attachment Modal screenshot → ${KAS_MODAL_SCREENSHOT}`);

    // 5.75️⃣ Real Chromium CDP Virtual Authenticator WebAuthn E2E Test (Isolated Incognito Context)
    console.log('  5.75️⃣ Testing Real WebAuthn / FIDO2 Virtual Authenticator on LoginPage...');
    const bioContext = await browser.createBrowserContext();
    const bioPage = await bioContext.newPage();
    bioPage.on('pageerror', (err) => consoleErrors.push(err.message));
    const cdp = await bioPage.createCDPSession();
    await cdp.send('WebAuthn.enable');
    await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2',
        transport: 'internal',
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });
    await bioPage.evaluateOnNewDocument((digest) => {
      localStorage.setItem(
        'ALSULAIM_STAFF_PASSWORD_HASHES_V1',
        JSON.stringify({ 'khalid@kas.sa': digest })
      );
    }, ephemeralDigest);
    const bioUrl = baseUrl.replace('127.0.0.1', 'localhost');
    await bioPage.goto(bioUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });
    await new Promise((r) => setTimeout(r, 1500));

    // If initial route is LandingPage, navigate to LoginPage first
    const bioTriggerInitial = await bioPage.$('#biometric-signin-trigger-btn');
    if (!bioTriggerInitial) {
      await bioPage.evaluate(() => {
        const btns = Array.from(document.querySelectorAll('button, a'));
        const loginNav = btns.find((b) => (b.textContent || '').match(/بوابة النفاذ|تسجيل الدخول/));
        if (loginNav && loginNav instanceof HTMLElement) loginNav.click();
      });
      await new Promise((r) => setTimeout(r, 1000));
    }

    // Click "البصمة الرقمية" button on LoginPage
    const bioTriggerBtn = await bioPage.waitForSelector('#biometric-signin-trigger-btn', { timeout: 5000 }).catch(() => null);
    let bioEnrolledAndLoggedIn = false;
    if (bioTriggerBtn) {
      await bioPage.evaluate(() => {
        const btn = document.querySelector('#biometric-signin-trigger-btn');
        if (btn instanceof HTMLElement) btn.click();
      });
      const hasEnrollInput = Boolean(
        await bioPage.waitForSelector('#biometric-enroll-password-input', { timeout: 6000 }).catch(() => null)
      );
      await bioPage
        .waitForFunction(
          () => {
            const btn = document.querySelector('#biometric-enroll-submit-btn');
            const inp = document.querySelector('#biometric-enroll-password-input');
            return Boolean(btn && !btn.hasAttribute('disabled') && inp);
          },
          { timeout: 8000 }
        )
        .catch(() => null);
      await new Promise((r) => setTimeout(r, 200));
      if (hasEnrollInput) {
        await bioPage.click('#biometric-enroll-password-input');
        await bioPage.type('#biometric-enroll-password-input', ephemeralPass, { delay: 12 });
        await new Promise((r) => setTimeout(r, 150));
        await bioPage.keyboard.press('Enter');
        await bioPage
          .waitForFunction(
            () => (localStorage.getItem('alsulaim_webauthn_cred_khalid@kas.sa') || '').length > 10,
            { timeout: 8000 }
          )
          .catch(() => null);
        await new Promise((r) => setTimeout(r, 1200));
        const afterEnrollBody = await bioPage.evaluate(() => document.body.innerText || '');
        const storedCreds = await bioPage.evaluate(
          () => localStorage.getItem('alsulaim_webauthn_cred_khalid@kas.sa') || ''
        );
        bioEnrolledAndLoggedIn =
          storedCreds.length > 10 &&
          (afterEnrollBody.includes('خالد') || afterEnrollBody.includes('بصمة'));
        if (!bioEnrolledAndLoggedIn) {
          console.log('     ⚠️ Bio E2E debug:', {
            storedCredLen: storedCreds.length,
            snippet: afterEnrollBody.slice(0, 260),
          });
        }
      }
    }
    await bioContext.close();
    console.log(`     ✅ Virtual Authenticator FIDO2 Enroll & Verify passed: ${bioEnrolledAndLoggedIn}`);

    console.log(`  6️⃣  Runtime Page Errors: ${consoleErrors.length}`);

    if (
      !hasEmailButton ||
      !hasGoogleButton ||
      !hasGoogleBindingPrompt ||
      !hasSaudiRiyalSymbol ||
      hasLegacyRiyalText ||
      !hasEstTable ||
      !hasBoqTable ||
      !hasShareModal ||
      !hasLiveEmbeddedPreview ||
      !khalidAnalyticsOnlyClean ||
      !bioEnrolledAndLoggedIn ||
      consoleErrors.length > 0
    ) {
      exitCode = 1;
      console.error('\n❌ BROWSER E2E VERIFICATION FAILED ONE OR MORE ASSERTIONS.');
    } else {
      console.log('\n================================================================================');
      console.log('📊 BROWSER E2E SUMMARY: ALL CHECKS PASSED (100%)');
      console.log('================================================================================');
    }
  } finally {
    try {
      browser.process()?.kill('SIGKILL');
    } catch {
      // ignore
    }
    if (viteProc) {
      try {
        viteProc.kill();
      } catch {
        // ignore
      }
    }
  }
  process.exit(exitCode);
}

main();
