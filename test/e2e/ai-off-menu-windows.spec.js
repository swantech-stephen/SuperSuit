const { test, expect, openApp } = require("./helpers");
const { sweep } = require("./menu-sweep");

// With no AI model and offline mode on (#1423): every window still opens clean, none is a dead end (says it needs a
// model and offers nothing to do by hand), and opening one doesn't reach for a host outside this computer
test("with the AI off and offline, no menu window is a dead end or reaches outside", async ({ page }) => {
  test.setTimeout(600_000);
  const outside = [];
  // The page libraries (the PDF reader, the map's code) still come from their CDNs the first time they are needed;
  // keeping copies with the app is its own decision (#93), so those two hosts are not counted here
  page.on("request", r => { const u = r.url(); if (/^https?:\/\//.test(u) && !/^https?:\/\/(127\.0\.0\.1|localhost|cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net)[:/]/.test(u)) outside.push(u); });
  await openApp(page);
  expect(await page.evaluate(() => setOfflineMode(true))).toBe(true);
  try {
    expect(await page.evaluate(() => window.aiAvailable)).toBeFalsy();
    let seen = 0;
    const { found } = await sweep(page, () => {
      const ds = [...document.querySelectorAll("dialog[open]")], d = ds[ds.length - 1];
      if (!d) return [];
      const text = d.innerText || "";
      if (!/needs an AI model|No AI model is connected|AI isn't set up|needs the internet|while offline/i.test(text)) return [];
      // something a person can do here by hand: a field, or a button that isn't Close, Cancel or a way to settings
      const byHand = [...d.querySelectorAll("input:not([type=hidden]), select, textarea, button, a[href], label:has(input[type=file])")].filter(el => el.offsetParent && !el.disabled && !/^(close|cancel|done|ok|open ai settings|ai settings|×|✕)$/i.test((el.innerText || el.getAttribute("aria-label") || "").trim()));
      return byHand.length ? [] : ["a dead end: it needs a model or the internet and offers nothing to do by hand"];
    }, async call => { const now = outside.slice(seen); seen = outside.length; return now.length ? [`${call} reached outside: ${[...new Set(now.map(u => new URL(u).host))].join(", ")}`] : []; });
    expect(found).toEqual([]);
  } finally {
    await page.evaluate(() => setOfflineMode(false));
  }
});
