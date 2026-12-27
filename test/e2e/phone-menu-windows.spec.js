// Every window a menu item opens, on a phone-sized screen: nothing in the window runs off the side.
const { test, expect } = require("./helpers");
const { sweep } = require("./menu-sweep");

test("on a phone, no menu window runs off the side of the screen", async ({ page }) => {
  test.setTimeout(600_000);
  await page.setViewportSize({ width: 390, height: 800 });
  const { found } = await sweep(page, () => {
    const ds = [...document.querySelectorAll("dialog[open]")], d = ds[ds.length - 1];
    if (!d) return [];
    const out = [];
    const r = d.getBoundingClientRect();
    if (r.right > window.innerWidth + 2 || r.left < -2) out.push(`the window is ${Math.round(r.width)}px wide at ${Math.round(r.left)}`);
    // inside something that scrolls sideways (a wide table) is fine
    const scrolls = el => { for (let p = el.parentElement; p && p !== d.parentElement; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if ((o === "auto" || o === "scroll" || o === "hidden") && p !== d) return true; } return false; };
    const wide = [...d.querySelectorAll("*")].filter(el => { const b = el.getBoundingClientRect(); return b.width > 0 && b.right > window.innerWidth + 2 && !scrolls(el); });
    if (wide.length) out.push(`runs off the side: ${wide.slice(0, 3).map(el => `<${el.tagName.toLowerCase()} class="${String(el.className).slice(0, 40)}">`).join(" ")}`);
    return out;
  });
  expect(found).toEqual([]);
});
