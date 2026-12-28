const test = require("node:test");
const assert = require("node:assert");
const S = require("../modules/show-screen");

const cmds = [
  { label: "Deadlines", group: "Dates and deadlines", detail: "Every date in the case" },
  { label: "Ask for more time", group: "Dates and deadlines" },
  { label: "Security deposit", group: "Everyday disputes pack (off)", detail: "Get a deposit back" },
  { label: "Damages", group: "Money" }, { label: "Payments", group: "Money" },
  { label: "Open case board", group: "Tools" }, { label: "Go to Chronology", group: "Tabs" },
  { label: "Undo", group: "Tools" }, { label: "Start over with an empty case", group: "File" },
  { label: "Three Little Pigs v. Wolfe", group: "Demo cases (fairy tales)" }, { label: "Load from cloud", group: "Your cases" },
  { label: "Export binder", group: "Export and print" }, { label: "AI settings", group: "Settings" },
  { label: "Import case file or restore a backup", group: "Backup" }];

test("what replaces, sends or takes back the matter is the person's to open", () => {
  assert.deepStrictEqual(cmds.filter(c => !S.allowed(c)).map(c => c.label), ["Undo", "Start over with an empty case", "Three Little Pigs v. Wolfe", "Load from cloud", "Export binder", "AI settings", "Import case file or restore a backup"]);
  assert.match(S.pick(cmds, "undo").error, /for the person to open/);
  assert.match(S.pick(cmds, "Three Little Pigs v. Wolfe").error, /for the person to open/);
  assert.match(S.pick(cmds, "pigs").error, /No window here/);
  assert.strictEqual(S.allowed(null), false);
});

test("a few words pick one window, or name the few it could be", () => {
  assert.strictEqual(S.pick(cmds, "deadlines").command.label, "Deadlines");
  assert.strictEqual(S.pick(cmds, "case board").command.label, "Open case board");
  assert.strictEqual(S.pick(cmds, "Chronology").command.label, "Go to Chronology");
  assert.strictEqual(S.pick(cmds, "more time").command.label, "Ask for more time");
  assert.strictEqual(S.pick(cmds, "get a deposit back").command.label, "Security deposit");   // by its description
  assert.deepStrictEqual(S.pick(cmds, "money").choices, [{ window: "Damages", under: "Money" }, { window: "Payments", under: "Money" }]);
  assert.ok(S.pick(cmds, "").error);
  assert.ok(S.off(S.pick(cmds, "security deposit").command));
});

test("the list is by menu heading, and leaves out what can't be opened", () => {
  const all = S.listing(cmds);
  assert.strictEqual(all.count, 7);
  assert.deepStrictEqual(all.groups.Money, ["Damages", "Payments"]);
  assert.deepStrictEqual(all.groups.Tools, ["case board"]);
  assert.strictEqual(all.groups.File, undefined);
  assert.deepStrictEqual(S.listing(cmds, "dates").groups, { "Dates and deadlines": ["Deadlines", "Ask for more time"] });
  assert.strictEqual(S.listing(cmds, "zzz").count, 0);
});

test("a window named with the words comes before one that only mentions them", () => {
  const list = [
    { label: "Security deposit", group: "Housing", detail: "Get a deposit back" },
    { label: "Roommate dispute", group: "Housing", detail: "Rent, bills and the deposit" },
    { label: "Depositions", group: "Organize" }, { label: "Deadlines", group: "Dates", detail: "deposit due dates" }];
  assert.deepStrictEqual(S.find(list, "deposit").map(c => c.label), ["Security deposit", "Depositions"]);
  assert.deepStrictEqual(S.listing(list, "deposit").best, ["Security deposit", "Depositions"]);
  assert.strictEqual(S.pick(list, "deposit").choices.length, 2);
  assert.deepStrictEqual(S.find(list, "bills").map(c => c.label), ["Roommate dispute"]);   // only in a description: still found
  assert.strictEqual(S.listing(list).best, undefined);
});

test("a next step's button is pressed for the person only when it opens something", () => {
  assert.strictEqual(S.opens({ label: "Case board", fn: "openCaseBoard" }), true);
  assert.strictEqual(S.opens({ label: "Open the chronology", fn: "setWorkspaceTab", arg: "timeline" }), true);
  assert.strictEqual(S.opens({ label: "Draft the letter", fn: "generateGoodFaithLetter" }), false);
  assert.strictEqual(S.opens({ label: "x", fn: "opener" }), false);
  assert.strictEqual(S.opens(null), false);
});

test("the top window's boxes: labelled ones only, secrets left out, long values cut", () => {
  const out = S.boxes([
    { label: "Deposit paid:", value: " 1,200.00 ", kind: "amount", from: "Exhibit 3, Pg 1" },
    { label: "Moved out", value: "", kind: "date" },
    { label: "Paid with", value: "—", kind: "choice", choices: ["—", "Card", "Cash"] },
    { label: "", value: "no label" },
    { label: "Password", value: "hunter2", secret: true },
    { label: "What happened", value: "x".repeat(300), kind: "long text" },
    { label: "State", value: "Georgia", kind: "choice", choices: ["Georgia", "Alabama"] },
    { label: "Deposit paid", value: "a second box with the same label" }
  ]);
  assert.deepStrictEqual(out.boxes.map(b => b.label), ["Deposit paid", "Moved out", "Paid with", "What happened", "State"]);
  assert.deepStrictEqual(out.boxes[2], { label: "Paid with", empty: true, kind: "choice", choices: ["—", "Card", "Cash"] });
  assert.deepStrictEqual(out.boxes[0], { label: "Deposit paid", value: "1,200.00", kind: "amount", from: "Exhibit 3, Pg 1" });
  assert.deepStrictEqual(out.boxes[1], { label: "Moved out", empty: true, kind: "date" });
  assert.strictEqual(out.boxes[3].value.length, 201);
  assert.deepStrictEqual(out.boxes[4].choices, ["Georgia", "Alabama"]);
  assert.ok(!JSON.stringify(out).includes("hunter2"));
  const many = S.boxes(Array.from({ length: 50 }, (_, i) => ({ label: `Box ${i}`, value: "v" })));
  assert.strictEqual(many.boxes.length, 40);
  assert.strictEqual(many.moreBoxes, 10);
  assert.deepStrictEqual(S.boxes([]), { boxes: [] });
});
