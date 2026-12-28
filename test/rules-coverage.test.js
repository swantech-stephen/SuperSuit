// Run with: npm test
// docs/RULES-COVERAGE.md is generated from modules/jurisdictions.js; it must be current.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { report } = require("../dev tools/rules-coverage");

test("docs/RULES-COVERAGE.md is current (run npm run rules-coverage -- --write)", () => {
  // A Windows checkout has CRLF line ends; the file is current all the same
  assert.equal(fs.readFileSync(path.join(__dirname, "..", "docs", "RULES-COVERAGE.md"), "utf8").replace(/\r\n/g, "\n"), report());
});
