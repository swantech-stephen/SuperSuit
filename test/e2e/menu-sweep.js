// The sweep the menu-windows tests share: opens every window a menu item opens on a filled case, runs a check on
// each, and closes it. Each kind of check is its own test file (menu-windows, phone-menu-windows and ai-off-menu-windows) so CI can run them on
// separate runners (their names put them far apart in the list, which is how the shards are cut): one sweep takes about three and a half minutes.
const { openApp } = require("./helpers");

// Items that leave the page, start a new case, print or open another browser window
const SKIP = /^(signOut|logout|startEmptyCase|newCase|deleteCase|printCase|exportCase|downloadCase|importCase|openCaseChannel|openPresentation|startPresentation|restartServer|print)/i;

async function sweep(page, check, after) {
  if (!after) await openApp(page);
  await page.evaluate(() => { caseData = JSON.parse(JSON.stringify(DemoCases.DEMO_CASES.pigs.data)); saveCaseState(); renderAll(); });
  await page.waitForTimeout(500);
  const calls = (await page.evaluate(() => [...new Set([...document.querySelectorAll("button.menu-item[onclick]")].map(b => b.getAttribute("onclick")))].filter(c => /^[a-zA-Z]+\(\)$/.test(c)))).filter(c => !SKIP.test(c));
  const found = [];
  for (const call of calls) {
    await page.evaluate(c => { try { const r = window[c.replace("()", "")](); if (r && r.catch) r.catch(e => console.error(`${c} rejected: ${e && e.message}`)); } catch (e) { console.error(`${c} threw: ${e.message}`); } }, call);
    await page.waitForTimeout(250);
    const bad = await page.evaluate(check);
    if (bad && bad.length) found.push(`${call}: ${bad.join("; ")}`);
    if (after) found.push(...await after(call));
    for (let i = 0; i < 4; i++) { if (!(await page.evaluate(() => document.querySelectorAll("dialog[open]").length))) break; await page.keyboard.press("Escape"); await page.waitForTimeout(50); }
    await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach(d => { try { d.close(); } catch { /* already closed */ } }));
  }
  return { calls, found };
}

module.exports = { sweep };
