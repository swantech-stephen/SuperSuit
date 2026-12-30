// By default the app loads each module as its own file (easy to develop and debug); joining them is opt-in with
// OPENCASE_BUNDLE=1 (modules/app-bundle.js, covered by test/app-bundle.test.js). The browser tests run joined, since
// every test loads the app afresh (start-server.js); E2E_UNBUNDLED=1 runs them as a developer's server serves it.
const { test, expect, openApp } = require("./helpers");

const UNBUNDLED = process.env.E2E_UNBUNDLED === "1";

test("with E2E_UNBUNDLED the browser loads the modules one by one, as it does by default", async ({ page }) => {
  test.skip(!UNBUNDLED, "this run serves the app joined");
  const loaded = [];
  page.on("request", r => loaded.push(new URL(r.url()).pathname));
  await openApp(page);
  expect(loaded).toContain("/modules/esc.js");
  const check = await page.evaluate(async () => ({
    main: (await (await fetch("/main.js")).text()).includes("from './modules/index.js'"),
    map: (await fetch("/main.js.map")).status,
  }));
  expect(check).toEqual({ main: true, map: 404 });
});

test("the browser tests load the app as one script and one stylesheet, with a source map", async ({ page }) => {
  test.skip(UNBUNDLED, "this run loads the modules one by one");
  const loaded = [];
  page.on("request", r => loaded.push(new URL(r.url()).pathname));
  await openApp(page);
  expect(loaded.filter(p => p.startsWith("/modules/") || p.startsWith("/styles/"))).toEqual([]);
  expect(loaded).toEqual(expect.arrayContaining(["/main.js", "/style.css"]));
  expect(await page.evaluate(async () => (await fetch("/main.js.map")).status)).toBe(200);
  // The same app: its functions and its shared modules are there
  expect(await page.evaluate(() => [typeof renderAll, typeof CaseDocs, typeof AgentTools])).toEqual(["function", "object", "object"]);
});
