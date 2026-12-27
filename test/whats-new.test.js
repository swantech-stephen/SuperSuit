// What changed (#1487): the changelog as entries, and what a page shows when it opens on newer code
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const W = require("../modules/whats-new");

const MD = `# Changelog

Words about the file. - **Not an entry.** It is above every version.

## Unreleased

### New

- **Inbox folder.** Point your scanner at a **folder** and \`SuperSuit\` offers its files ([#1481](https://example.com)).
- **Version tag:** shows what is running.

### Fixed

- **A backup with no .zip name opens.** It is recognised by its first bytes.
- plain bullet without a title

## 1.1.0

### New

- **Packs.** Tools a matter doesn't use are off.
`;

test("the changelog becomes entries: title, plain words, section and version", () => {
  const e = W.parse(MD);
  assert.deepStrictEqual(e.map(x => [x.title, x.section, x.version]), [
    ["Inbox folder", "New", "Unreleased"], ["Version tag", "New", "Unreleased"],
    ["A backup with no .zip name opens", "Fixed", "Unreleased"], ["Packs", "New", "1.1.0"]]);
  assert.strictEqual(e[0].text, "Point your scanner at a folder and SuperSuit offers its files (#1481).");
  assert.strictEqual(e[0].key, "inbox folder");
  assert.strictEqual(W.parse(MD, 2).length, 2);
  assert.deepStrictEqual(W.parse(""), []);
});

test("nothing the first time or on a plain reload; the new entries after an update", () => {
  const all = W.parse(MD);
  const old = all.slice(2);                                   // what the page had before: the fix and Packs
  const first = W.onOpen(old, { version: "1.1.0", commit: "aaa" }, null);
  assert.deepStrictEqual(first.show, []);
  assert.deepStrictEqual(first.keep.seen, old.map(e => e.key));

  const reload = W.onOpen(all, { version: "1.1.0", commit: "aaa" }, first.keep);   // same code: an entry on disk isn't an update yet
  assert.deepStrictEqual(reload.show, []);
  assert.deepStrictEqual(reload.keep.seen, first.keep.seen);

  const updated = W.onOpen(all, { version: "1.1.0", commit: "bbb" }, reload.keep);
  assert.deepStrictEqual(updated.show.map(e => e.title), ["Inbox folder", "Version tag"]);
  assert.strictEqual(updated.keep.commit, "bbb");
  const again = W.onOpen(all, { version: "1.1.0", commit: "bbb" }, updated.keep);
  assert.deepStrictEqual(again.show, []);

  // "Unreleased" becoming a version number shows nothing twice
  const released = W.parse(MD.replace("## Unreleased", "## 1.2.0"));
  assert.deepStrictEqual(W.onOpen(released, { version: "1.2.0", commit: "ccc" }, again.keep).show, []);
  assert.deepStrictEqual(W.onOpen(all, { version: "1.2.0", commit: "ccc" }, { commit: "x" }).show, []);   // nothing kept that can be read: treated as the first time
});

test("the real changelog reads into entries with words in them", () => {
  const e = W.parse(fs.readFileSync(path.join(__dirname, "..", "CHANGELOG.md"), "utf8"));
  assert.ok(e.length >= 20);
  assert.ok(e.every(x => x.key && x.title && x.version));
  assert.ok(e.filter(x => x.text.length > 20).length > e.length * 0.9);
  assert.strictEqual(new Set(e.slice(0, 20).map(x => x.key)).size, 20);
});
