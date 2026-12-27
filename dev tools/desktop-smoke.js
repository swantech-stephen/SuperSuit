// First run of the desktop app, from a fresh home folder: the AI setup window, "Continue without downloading", the
// sign-in page opening on "create the account for this computer", then the workspace with a text file and a PDF added (the PDF read by the installer's own libraries). It found
// the app opening on the landing page ("Try the demo") instead of the sign-in.
// Run: (cd desktop && npm ci && npm run prepare-app) && xvfb-run -a node "dev tools/desktop-smoke.js" [folder for the screenshots]
// On Windows and macOS leave out xvfb-run. Exits 1 if a step fails; m1.png to m3.png are the screens it saw.
const { _electron } = require('playwright');
const path = require('path'), fs = require('fs'), os = require('os');
const H = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'supersuit-desktop-'));
const DESKTOP = path.join(__dirname, '..', 'desktop');
(async () => {
  const app = await _electron.launch({ executablePath: require(path.join(DESKTOP, 'node_modules', 'electron')), args: ['--no-sandbox', path.join(DESKTOP, 'main.js')], cwd: DESKTOP, env: { ...process.env, HOME: H, XDG_CONFIG_HOME: H + '/.config' }, timeout: 40000 });
  app.process().stderr.on('data', d => { const t = String(d); if (!/dbus|GPU|viz_main|Debugger|inspector/.test(t)) console.log('ERR ' + t.slice(0, 300)); });
  app.process().stdout.on('data', d => console.log('OUT ' + String(d).slice(0, 300)));
  const w = await app.firstWindow({ timeout: 45000 });
  const next = app.waitForEvent('window', { timeout: 60000 });
  await w.getByRole('button', { name: 'Continue without downloading' }).click();
  const m = await next;
  const errs = [];
  m.on('pageerror', e => errs.push('PAGEERROR ' + e.message.slice(0, 200)));
  m.on('console', c => { if (c.type() === 'error') errs.push('console ' + c.text().slice(0, 200)); });
  m.on('response', r => { if (r.status() >= 400) errs.push(r.status() + ' ' + r.url().slice(0, 120)); });
  await m.waitForLoadState('load');
  console.log('main:', await m.title(), m.url());
  await m.waitForTimeout(6000);
  console.log('url now:', m.url());
  await m.screenshot({ path: H + '/m1.png' });
  const heading = await m.locator('#sub-heading').innerText();
  console.log('heading:', heading, '| notice:', (await m.locator('#notice-box').innerText()).slice(0, 60));
  await m.locator('#email').fill('pat@example.com');
  await m.locator('#password').fill('correct horse battery');
  await m.locator('#btn-text').click();
  await m.waitForFunction(() => window.caseStateLoaded === true, null, { timeout: 60000 });
  await m.waitForTimeout(2500);
  await m.screenshot({ path: H + '/m2.png' });
  const added = await m.evaluate(async () => { await handleFiles([new File(["Receipt\nFeed store\nTotal $84.10"], "receipt.txt", { type: "text/plain" })], "exhibits"); await new Promise(r => setTimeout(r, 800)); return CaseDocs.exhibits(caseData).map(e => e.id); });
  console.log('added:', added, 'url:', m.url());
  // A PDF, read by the installer's own copy of the PDF reader (page-libs.js): this works with no internet
  const pdfBytes = [...fs.readFileSync(path.join(__dirname, '..', 'test', 'e2e', 'fixtures', 'medical.pdf'))];
  const pdf = await m.evaluate(async bytes => {
    const libs = { pdf: !!window.pdfjsLib, word: !!window.mammoth, zip: !!window.fflate, store: !!window.idbKeyval };
    await handleFiles([new File([new Uint8Array(bytes)], "medical.pdf", { type: "application/pdf" })], "exhibits");
    await new Promise(r => setTimeout(r, 1500));
    const ex = CaseDocs.exhibits(caseData).find(e => (e.pages || []).some(pg => /medical/.test((pg.original || {}).name || pg.name || "")));
    return { libs, pages: ex ? ex.pages.length : 0, words: ex ? (ex.pages[0].text || "").trim().split(/\s+/).length : 0, from: performance.getEntriesByType("resource").map(r => r.name).filter(n => /page-libs/.test(n)).length };
  }, pdfBytes);
  console.log('pdf:', JSON.stringify(pdf));
  await m.screenshot({ path: H + '/m3.png' });
  console.log('loaded:', await m.evaluate(() => ({ state: window.caseStateLoaded, ai: window.aiAvailable, dialogs: [...document.querySelectorAll('dialog[open]')].map(d => (d.querySelector('.app-dialog-title') || {}).textContent) })));
  console.log('errors:', JSON.stringify(errs.slice(0, 12)));
  if (!pdf.libs.pdf || !pdf.pages) { console.log('FAIL: the PDF was not read (is desktop/app/page-libs there? run npm run prepare-app in desktop/)'); app.process().kill('SIGKILL'); process.exit(1); }
  if (!added.length || !/create the account/.test(heading)) { console.log('FAIL: first run did not reach the workspace with a file'); app.process().kill('SIGKILL'); process.exit(1); }
  console.log('DONE', H);
  app.process().kill('SIGKILL');
  process.exit(0);
})().catch(e => { console.log('FAIL', e.message.slice(0, 600)); process.exit(1); });
