// Every window a menu item opens, on a filled case: it opens with no error, shows no "undefined", "NaN" or
// "[object Object]", and every field in it has a name a screen reader can say. One sweep over all of them, so a new
// window is covered the day it gets a menu item. (On a phone: phone-menu-windows.spec.js. With the AI off and
// offline: ai-off-menu-windows.spec.js.)
const { test, expect } = require("./helpers");
const { sweep } = require("./menu-sweep");

test("every menu window opens clean on a filled case, with every field named", async ({ page }) => {
  test.setTimeout(600_000);
  const { calls, found } = await sweep(page, () => {
    const ds = [...document.querySelectorAll("dialog[open]")], d = ds[ds.length - 1];
    if (!d) return [];
    const out = [];
    const odd = (d.innerText || "").match(/\bundefined\b|\bNaN\b|\[object Object\]|Invalid Date/g);
    if (odd) out.push(`shows "${[...new Set(odd)].join('", "')}"`);
    const named = el => el.closest("label") || el.getAttribute("aria-label") || el.getAttribute("aria-labelledby") || el.title || (el.id && d.querySelector(`label[for="${CSS.escape(el.id)}"]`));
    const unnamed = [...d.querySelectorAll("input:not([type=hidden]), select, textarea")].filter(el => el.offsetParent && !named(el));
    if (unnamed.length) out.push(`${unnamed.length} field${unnamed.length === 1 ? "" : "s"} with no name: ${unnamed.slice(0, 4).map(el => `<${el.tagName.toLowerCase()} ${[...el.attributes].filter(a => a.name !== "value").map(a => `${a.name}="${a.value.slice(0, 30)}"`).join(" ")}>`).join(" ")}`);
    return out;
  });
  expect(calls.length).toBeGreaterThan(300);
  expect(found).toEqual([]);
  // the fixture also fails the test on any page error or console error along the way
});
