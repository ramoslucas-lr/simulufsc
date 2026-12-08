import { createReadStream } from 'node:fs';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { extname, join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const DIST_DIR = resolve('dist');
const SCREENSHOT_DIR =
  '/home/ramos/.gemini/antigravity-cli/brain/c0a9f141-89f0-4373-9944-432e32118e03/scratch';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function startStaticServer() {
  return new Promise((resolvePromise) => {
    const server = http.createServer(async (req, res) => {
      const urlPath = (req.url ?? '/').split('?')[0];
      let filePath = join(DIST_DIR, urlPath === '/' ? 'index.html' : urlPath);
      try {
        const s = await stat(filePath);
        if (s.isDirectory()) {
          filePath = join(filePath, 'index.html');
        }
      } catch {
        filePath = join(DIST_DIR, urlPath, 'index.html');
      }

      try {
        await stat(filePath);
        const ext = extname(filePath);
        res.writeHead(200, { 'Content-Type': MIME[ext] ?? 'application/octet-stream' });
        createReadStream(filePath).pipe(res);
      } catch {
        res.writeHead(404);
        res.end('Not found');
      }
    });

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolvePromise({ server, port: addr.port });
    });
  });
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    this.ready = new Promise((res, rej) => {
      this.ws.addEventListener('open', res, { once: true });
      this.ws.addEventListener('error', rej, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }

  async call(method, params = {}) {
    await this.ready;
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.call('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.text || 'JS eval error');
    }
    return res.result?.value;
  }

  close() {
    this.ws.close();
  }
}

async function waitForPortFile(userDataDir) {
  const portFile = join(userDataDir, 'DevToolsActivePort');
  for (let i = 0; i < 60; i++) {
    try {
      const content = await readFile(portFile, 'utf8');
      const lines = content.trim().split('\n');
      if (lines[0]) return Number(lines[0]);
    } catch {
      await new Promise((r) => setTimeout(r, 150));
    }
  }
  throw new Error('Timeout waiting for Chrome DevToolsActivePort');
}

async function auditBundles() {
  console.log('=== Bundle Size Audit (dist/_astro) ===');
  const astroDir = join(DIST_DIR, '_astro');
  const files = (await readdir(astroDir)).sort();
  let totalJsRaw = 0;
  let totalJsGzip = 0;
  let totalCssRaw = 0;
  let totalCssGzip = 0;

  for (const f of files) {
    const buf = await readFile(join(astroDir, f));
    const gz = gzipSync(buf);
    if (f.endsWith('.js')) {
      totalJsRaw += buf.length;
      totalJsGzip += gz.length;
    } else if (f.endsWith('.css')) {
      totalCssRaw += buf.length;
      totalCssGzip += gz.length;
    }
    console.log(
      `  ${f.padEnd(40)} raw=${(buf.length / 1024).toFixed(2)} KB  gzip=${(gz.length / 1024).toFixed(2)} KB`
    );
  }
  console.log(
    `  TOTAL JS (incl. worker): raw=${(totalJsRaw / 1024).toFixed(2)} KB, gzip=${(totalJsGzip / 1024).toFixed(2)} KB`
  );
  console.log(
    `  TOTAL CSS: raw=${(totalCssRaw / 1024).toFixed(2)} KB, gzip=${(totalCssGzip / 1024).toFixed(2)} KB`
  );

  for (const route of ['sobre', 'privacidade', 'termos']) {
    const html = await readFile(join(DIST_DIR, route, 'index.html'), 'utf8');
    const hasSvelte = html.includes('SimulatorApp') || html.includes('astro-island');
    console.log(`  /${route} -> hasIslandOrSvelte=${hasSvelte}`);
  }
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  await mkdir(SCREENSHOT_DIR, { recursive: true });
  await auditBundles();

  const { server, port } = await startStaticServer();
  const baseUrl = `http://127.0.0.1:${port}`;
  const userDataDir = `/tmp/simulufsc-chrome-${process.pid}`;
  await mkdir(userDataDir, { recursive: true });

  const chrome = spawn(
    'google-chrome',
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      '--window-size=1440,900',
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  try {
    const cdpPort = await waitForPortFile(userDataDir);
    const list = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
    const target = list.find((t) => t.type === 'page');
    const cdp = new CdpClient(target.webSocketDebuggerUrl);

    await cdp.call('Page.enable');
    await cdp.call('Runtime.enable');
    await cdp.call('Log.enable');

    // Verify removed routes return 404
    for (const removed of ['/guia-horarios', '/como-montar-grade', '/campi']) {
      const r = await fetch(`${baseUrl}${removed}`);
      console.log(`  Removed route ${removed} -> HTTP ${r.status}`);
    }

    const routesToMeasure = ['/', '/sobre', '/privacidade', '/termos'];
    console.log('\n=== Headless Chrome Route & Web Vitals Audit ===');

    for (const route of routesToMeasure) {
      cdp.events.length = 0;
      await cdp.call('Emulation.setDeviceMetricsOverride', {
        width: 1440,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });

      await cdp.call('Page.addScriptToEvaluateOnNewDocument', {
        source: `
          window.__cls = 0;
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              if (!entry.hadRecentInput) window.__cls += entry.value;
            }
          }).observe({ type: 'layout-shift', buffered: true });
        `,
      });

      await cdp.call('Page.navigate', { url: `${baseUrl}${route}` });
      await sleep(750);

      const metrics = await cdp.eval(`(() => {
        const nav = performance.getEntriesByType('navigation')[0];
        const fcp = performance.getEntriesByName('first-contentful-paint')[0];
        return {
          title: document.title,
          cls: Number((window.__cls || 0).toFixed(4)),
          fcpMs: fcp ? Number(fcp.startTime.toFixed(1)) : null,
          dclMs: nav ? Number(nav.domContentLoadedEventEnd.toFixed(1)) : null,
          loadMs: nav ? Number(nav.loadEventEnd.toFixed(1)) : null,
          scrollOverflowX: document.documentElement.scrollWidth > window.innerWidth,
        };
      })()`);

      const errors = cdp.events.filter(
        (e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Log.entryAdded' && e.params?.entry?.level === 'error')
      );
      console.log(`  ${route}:`, JSON.stringify({ ...metrics, runtimeErrors: errors.length }));
    }

    // Interactive Desktop Flow: Setup Course + Mark Phase 1 + Add Unlocked Courses
    console.log('\n=== Interactive Course & Prerequisite Flow (Desktop 1440x900) ===');
    await cdp.call('Page.navigate', { url: `${baseUrl}/` });
    await sleep(800);
    await cdp.eval(`document.getElementById('consent-essential')?.click()`);
    await sleep(100);

    // Open CurriculumModal, verify custom combobox opens with 146 options, check Engenharia Elétrica, and pick 208
    await cdp.eval(`document.querySelector('.course-setup-btn')?.click()`);
    await sleep(250);
    await cdp.eval(`document.querySelector('.course-combo-trigger')?.click()`);
    await sleep(150);
    const courseOptionsCheck = await cdp.eval(`(() => {
      const items = Array.from(document.querySelectorAll('.course-combo-item'));
      const ee = items.find(b => b.textContent.includes('(202)'));
      const cc = items.find(b => b.textContent.includes('(208)'));
      cc?.click();
      return { totalOptions: items.length, eeOption: ee?.textContent?.trim(), ccOption: cc?.textContent?.trim() };
    })()`);
    console.log('  Curriculum picker combobox check:', JSON.stringify(courseOptionsCheck));
    await sleep(450);

    // Mark Fase 1 completed and verify no .curr-stats, compact '+' .grade-btn, and no 'Falta' prefix on prereqs
    await cdp.eval(`document.querySelector('.phase-block .phase-toggle')?.click()`);
    await sleep(200);

    const modalCheck = await cdp.eval(`(() => ({
      statsCount: document.querySelectorAll('.curr-stats').length,
      firstGradeBtnText: document.querySelector('.grade-btn')?.textContent?.trim(),
      lockedWithFalta: Array.from(document.querySelectorAll('.status-badge--locked')).filter(el => el.textContent.trim().startsWith('Falta')).length,
    }))()`);
    console.log('  Curriculum Modal check:', JSON.stringify(modalCheck));
    if (modalCheck.statsCount !== 0 || modalCheck.firstGradeBtnText !== '+' || modalCheck.lockedWithFalta !== 0) {
      throw new Error(`Curriculum modal check failed: ${JSON.stringify(modalCheck)}`);
    }

    const shotModal = await cdp.call('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(SCREENSHOT_DIR, 'desktop-curriculum-modal.png'), Buffer.from(shotModal.data, 'base64'));

    await cdp.eval(`document.querySelector('.done-btn')?.click()`);
    await sleep(200);

    // Check clean search popover (no .popover-filters and no .hit-stats)
    await cdp.eval(`(() => {
      const inp = document.getElementById('course-search');
      inp?.focus();
      inp?.dispatchEvent(new FocusEvent('focus', { bubbles: true }));
    })()`);
    await sleep(200);
    const searchCheck = await cdp.eval(`(() => ({
      popoverFiltersCount: document.querySelectorAll('.popover-filters').length,
      hitStatsCount: document.querySelectorAll('.hit-stats').length,
      hitsCount: document.querySelectorAll('.hit-item').length,
    }))()`);
    console.log('  Search popover check:', JSON.stringify(searchCheck));
    if (searchCheck.popoverFiltersCount !== 0 || searchCheck.hitStatsCount !== 0 || searchCheck.hitsCount === 0) {
      throw new Error(`Search check failed: ${JSON.stringify(searchCheck)}`);
    }
    await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await sleep(100);

    // Open "Do meu curso" drawer via .course-drawer-btn, check zero clipping on .cm-add-btn, and test filters
    await cdp.eval(`document.querySelector('.course-drawer-btn')?.click()`);
    await sleep(200);

    const filterCheck = await cdp.eval(`(() => {
      const listEl = document.querySelector('.course-match-list');
      const listRect = listEl?.getBoundingClientRect();
      const rows = Array.from(document.querySelectorAll('.cm-row'));
      let clippedAddBtns = 0;
      for (const row of rows) {
        const btn = row.querySelector('.cm-add-btn');
        const bRect = btn?.getBoundingClientRect();
        if (!bRect || !listRect || bRect.width < 20 || bRect.right > listRect.right + 1) {
          clippedAddBtns++;
        }
      }
      const allCount = rows.length;
      const obrBtn = Array.from(document.querySelectorAll('.seg-group button')).find(b => b.textContent.trim() === 'Obrigatórias');
      obrBtn?.click();
      return { allCount, clippedAddBtns };
    })()`);
    await sleep(150);
    const obrCount = await cdp.eval(`document.querySelectorAll('.cm-row').length`);
    await cdp.eval(`Array.from(document.querySelectorAll('.seg-group button')).find(b => b.textContent.trim() === 'Obrig. e Opt.')?.click()`);
    await sleep(150);
    console.log('  Course filters check:', JSON.stringify({ availableOffered: filterCheck.allCount, clippedAddBtns: filterCheck.clippedAddBtns, obrCount }));
    if (filterCheck.clippedAddBtns > 0) {
      throw new Error(`Clipped add buttons detected in Do meu curso: ${filterCheck.clippedAddBtns}`);
    }

    // Verify F1 chip is green (.is-done), empty message says "Fase 1 concluída.", and Saturday is always shown without .sat-pill
    const f1BtnDone = await cdp.eval(`(() => {
      const f1 = Array.from(document.querySelectorAll('.phase-chip')).find(b => b.textContent.trim() === 'F1');
      f1?.click();
      return Boolean(f1?.classList.contains('is-done'));
    })()`);
    await sleep(150);
    const f1EmptyMsg = await cdp.eval(`document.querySelector('.empty-worksheet p')?.textContent?.trim()`);
    const satCheck = await cdp.eval(`(() => ({
      hasSatToggle: Boolean(document.querySelector('.sat-pill')),
      dayCount: document.querySelectorAll('.day-header').length,
      lastDay: document.querySelector('.day-header:last-of-type')?.textContent?.trim(),
    }))()`);
    console.log('  Completed Fase 1 & Saturday check:', JSON.stringify({ f1BtnDone, f1EmptyMsg, ...satCheck }));
    if (!f1BtnDone || f1EmptyMsg !== 'Fase 1 concluída.' || satCheck.hasSatToggle || satCheck.dayCount !== 6) {
      throw new Error(`UI assertion failed: ${JSON.stringify({ f1BtnDone, f1EmptyMsg, ...satCheck })}`);
    }
    await cdp.eval(`Array.from(document.querySelectorAll('.phase-chip')).find(b => b.textContent.trim() === 'Todas')?.click()`);
    await sleep(150);

    const shotCourseTab = await cdp.call('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(SCREENSHOT_DIR, 'desktop-course-tab.png'), Buffer.from(shotCourseTab.data, 'base64'));

    // Add 3 courses from the full-width drawer and close drawer
    const addedFromCourse = await cdp.eval(`(() => {
      const rows = Array.from(document.querySelectorAll('.cm-row'));
      const added = [];
      for (const r of rows.slice(0, 3)) {
        r.click();
        added.push(r.querySelector('.cm-code')?.textContent?.trim());
      }
      return added;
    })()`);
    await sleep(200);
    await cdp.eval(`document.querySelector('.drawer-close-btn')?.click()`);
    await sleep(250);

    const simState = await cdp.eval(`(() => ({
      chips: document.querySelectorAll('.sel-chip').length,
      counter: document.querySelector('.step-label')?.textContent?.trim(),
      sortLabel: document.querySelector('.sort-label')?.textContent?.trim(),
      blocks: document.querySelectorAll('.class-block').length,
    }))()`);
    console.log('  Added from course:', addedFromCourse, 'State:', JSON.stringify(simState));
    const toolbarCheck = await cdp.eval(`(() => ({
      stepper: document.querySelectorAll('.stepper').length,
      stats: document.querySelectorAll('.summary-stats').length,
      sort: document.querySelectorAll('.sort-pill').length,
    }))()`);
    console.log('  Removed toolbar check:', JSON.stringify(toolbarCheck));
    if (toolbarCheck.stepper || toolbarCheck.stats || toolbarCheck.sort || simState.chips !== 3) {
      throw new Error(`Toolbar cleanup check failed: ${JSON.stringify({ toolbarCheck, chips: simState.chips })}`);
    }

    // Test clicking .sel-chip-label (without .turma-trigger), check 'vagas' text, and 1-click pin
    const triggerCount = await cdp.eval(`document.querySelectorAll('.turma-trigger').length`);
    await cdp.eval(`document.querySelector('.sel-chip .sel-chip-label')?.click()`);
    await sleep(180);
    const firstSeatsText = await cdp.eval(`document.querySelector('.turma-popover .t-seats')?.textContent?.trim()`);
    const hasOpenOnlyBtn = await cdp.eval(`Array.from(document.querySelectorAll('.turma-popover .sel-actions button')).some(b => b.textContent.includes('Só com vaga'))`);
    await cdp.eval(`document.querySelector('.turma-popover .turma-pick-btn')?.click()`);
    await sleep(250);
    const pinBadge = await cdp.eval(`document.querySelector('.sel-chip .pin-badge')?.textContent?.trim()`);
    console.log('  Turma popover check:', JSON.stringify({ triggerCount, firstSeatsText, hasOpenOnlyBtn, pinBadge }));
    if (triggerCount !== 0 || !firstSeatsText?.includes('vaga') || hasOpenOnlyBtn) {
      throw new Error(`Turma popover check failed: ${JSON.stringify({ triggerCount, firstSeatsText, hasOpenOnlyBtn })}`);
    }

    const shotPicker = await cdp.call('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(SCREENSHOT_DIR, 'desktop-turma-picker.png'), Buffer.from(shotPicker.data, 'base64'));

    // Close popover and unpin back to Auto
    await cdp.eval(`document.querySelector('.tp-close')?.click()`);
    await cdp.eval(`document.querySelector('.sel-chip .pin-badge')?.click()`);
    await sleep(200);

    // Test Google Calendar export modal (.gcal-btn -> .cal-export-dialog)
    await cdp.eval(`document.querySelector('.gcal-btn')?.click()`);
    await sleep(200);
    const gcalModalCheck = await cdp.eval(`(() => {
      const dlg = document.querySelector('.cal-export-dialog');
      const dates = Array.from(document.querySelectorAll('.cal-export-dialog input[type="date"]')).map(i => i.value);
      const linksCount = document.querySelectorAll('.cal-export-dialog .link-row').length;
      const hasDownloadBtn = Boolean(document.querySelector('.gcal-download-btn'));
      const importHref = document.querySelector('.gcal-import-link')?.getAttribute('href');
      return { open: Boolean(dlg?.open), dates, linksCount, hasDownloadBtn, importHref };
    })()`);
    console.log('  Google Calendar modal check:', JSON.stringify(gcalModalCheck));
    if (!gcalModalCheck.open || gcalModalCheck.dates[0] !== '2027-03-01' || gcalModalCheck.dates[1] !== '2027-07-09' || !gcalModalCheck.hasDownloadBtn || gcalModalCheck.linksCount === 0) {
      throw new Error(`Google Calendar modal check failed: ${JSON.stringify(gcalModalCheck)}`);
    }
    const shotGcal = await cdp.call('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(SCREENSHOT_DIR, 'desktop-gcal-modal.png'), Buffer.from(shotGcal.data, 'base64'));
    await cdp.eval(`document.querySelector('.cal-export-dialog .done-btn')?.click()`);
    await sleep(150);

    // Check right-rail above-the-fold ad visibility
    const sideAdCheck = await cdp.eval(`(() => {
      const r = document.getElementById('ad-home-side-rect')?.getBoundingClientRect();
      return r ? { top: Math.round(r.top), bottom: Math.round(r.bottom), width: Math.round(r.width) } : null;
    })()`);
    console.log('  Side ad above-the-fold check:', JSON.stringify(sideAdCheck));
    if (!sideAdCheck || sideAdCheck.top < 0 || sideAdCheck.bottom > 900 || sideAdCheck.width < 280) {
      throw new Error(`Side ad not visible above the fold: ${JSON.stringify(sideAdCheck)}`);
    }

    // Test Help dialog popup (#help-trigger / #help-dialog)
    await cdp.eval(`document.getElementById('help-trigger')?.click()`);
    await sleep(150);
    const helpDialogOpen = await cdp.eval(`Boolean(document.getElementById('help-dialog')?.open)`);
    await cdp.eval(`document.getElementById('help-close')?.click()`);
    await sleep(150);
    console.log('  Help dialog check:', JSON.stringify({ helpDialogOpen }));
    if (!helpDialogOpen) {
      throw new Error('Help dialog did not open');
    }

    const shotHomeLight = await cdp.call('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(SCREENSHOT_DIR, 'desktop-home-light.png'), Buffer.from(shotHomeLight.data, 'base64'));

    // Toggle to Dark mode and capture desktop-home-dark.png
    await cdp.eval(`document.documentElement.setAttribute('data-theme', 'dark')`);
    await sleep(200);
    const shotHomeDark = await cdp.call('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(SCREENSHOT_DIR, 'desktop-home-dark.png'), Buffer.from(shotHomeDark.data, 'base64'));
    await cdp.eval(`document.documentElement.setAttribute('data-theme', 'light')`);
    await sleep(100);

    // Mobile 390x844
    await cdp.call('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await cdp.call('Page.navigate', { url: `${baseUrl}/` });
    await sleep(600);
    const mobileCheck = await cdp.eval(`(() => ({
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
      blocks: document.querySelectorAll('.class-block').length
    }))()`);
    console.log('  Mobile 390x844 check:', JSON.stringify(mobileCheck));

    const shotMob = await cdp.call('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(SCREENSHOT_DIR, 'mobile-home.png'), Buffer.from(shotMob.data, 'base64'));

    cdp.close();
  } finally {
    chrome.kill('SIGKILL');
    server.close();
    await rm(userDataDir, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
