// Server-only: keeps the server running (#1484). `npm run start` runs start.js, which runs this: it starts
// server.js as a child and, when the child exits with AppVersion.RESTART_CODE (an update asked for a restart),
// starts it again. Any other exit ends the supervisor with the same code. Only Node's own modules, like deps-check.
const path = require("path");
const { RESTART_CODE } = require("./app-version");

/**
 * opts (all optional, for the tests): spawn, script, args, env, exit(code), log, proc (for signals), maxFast.
 * Returns { child() } so a test can look at the running child.
 */
function run(opts = {}) {
  const spawn = opts.spawn || require("child_process").spawn;
  const script = opts.script || path.join(__dirname, "..", "server.js");
  const exit = opts.exit || (code => process.exit(code));
  const log = opts.log || (line => console.log(line));
  const proc = opts.proc || process;
  const maxFast = opts.maxFast == null ? 5 : opts.maxFast;
  const now = opts.now || (() => Date.now());
  let child = null, stopping = false, fast = 0, startedAt = 0;

  const start = () => {
    startedAt = now();
    child = spawn(process.execPath, [script, ...(opts.args || process.argv.slice(2))], { stdio: "inherit", env: { ...(opts.env || process.env), SUPERSUIT_SUPERVISED: "1" } });
    child.on("exit", (code, signal) => {
      child = null;
      if (stopping) return exit(code == null ? 0 : code);
      if (code !== RESTART_CODE) return exit(code == null ? (signal ? 1 : 0) : code);
      // A server that asks to restart again and again within seconds is broken: stop rather than spin
      fast = now() - startedAt < 5000 ? fast + 1 : 0;
      if (fast >= maxFast) { log("SuperSuit kept restarting right after it started. Stopping; run npm run start again once the error above is fixed."); return exit(1); }
      log("Starting SuperSuit again with the new code…");
      start();
    });
    child.on("error", err => { log(`Couldn't start SuperSuit: ${err.message}`); exit(1); });
  };

  // Ctrl+C and a stop from outside reach the server, and the supervisor ends when it does
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    proc.on(sig, () => { stopping = true; if (child) { try { child.kill(sig); } catch {} } else exit(0); });
  }
  start();
  return { child: () => child };
}

module.exports = { run };
