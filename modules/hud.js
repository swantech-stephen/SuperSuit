// The HUD (heads-up display): the few readings a person wants without opening anything. Whether they are on the
// clock, the next date ahead, what is waiting on them, today's notes, and the documents. Each reading names the
// window that shows the rest. Pure logic shared with the tests; the strip on the screen is open-hud.js and the
// agent's tool is agent-tool-hud.js. Reading never changes the matter.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Hud = factory();
})(typeof self !== "undefined" ? self : this, function () {
  const isNode = typeof module === "object" && module.exports;
  const NAMES = { "companion-apps": "CompanionApps", "work-clock": "WorkClock", "calendar-export": "CalendarExport", "waiting-on-you": "WaitingOnYou", "to-check": "ToCheck", testify: "Testify" };
  const lib = name => (isNode ? require(`./${name}`) : self[NAMES[name]]);
  const str = v => (v == null ? "" : String(v));
  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const clip = (s, n = 70) => (str(s).length > n ? `${str(s).slice(0, n - 1)}…` : str(s));
  const safe = (fn, or) => { try { return fn(); } catch (_) { return or; } };
  const p2 = n => String(n).padStart(2, "0");
  /** YYYY-MM-DDTHH:MM on this computer's clock, the form the Work hours clock keeps */
  const stamp = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}`;
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const shortDate = iso => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;
  const gapDays = (a, b) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000);

  /** Hours: on or off the clock, and the hours today and this week */
  function clock(caseData, now) {
    const C = lib("companion-apps").CLOCK, w = lib("work-clock").read(caseData);
    const at = stamp(now), sum = C.summary(w.punches, { now: at, weekStart: w.weekStart });
    const open = C.shifts(w.punches, { now: at }).shifts.filter(s => s.open).pop();
    const since = open ? open.start.slice(11, 16) : "";
    const job = open && open.punches && open.punches[0] && open.punches[0].job ? str(open.punches[0].job) : "";
    return { id: "clock", label: "Hours", status: sum.status, since, job,
      value: sum.status === "in" ? `On since ${since}` : sum.status === "break" ? "On a break" : "Off the clock",
      detail: `${sum.today} h today · ${sum.week} h this week`, tone: sum.status === "out" ? "" : "on", open: "openWorkClock",
      // what the clock can do next, in order: the strip draws a button for each
      punches: sum.status === "in" ? ["break", "out"] : sum.status === "break" ? ["back", "out"] : ["in"] };
  }

  /** The next date ahead (a deadline, a renewal, a hearing), and how many have passed */
  function next(caseData, now) {
    // every dated thing the calendar knows (deadlines, renewals, hearings); passed counts only what was due from the person
    const today = stamp(now).slice(0, 10), all = lib("calendar-export").events(caseData, { now });
    const d = { today };
    const passed = all.filter(x => x.date < today && /^(response|rule)-/.test(str(x.uid))).length;
    const e = all.filter(x => str(x.date) >= today).sort((x, y) => str(x.date).localeCompare(str(y.date)))[0];
    if (!e) return { id: "next", label: "Next date", value: passed ? `${passed} passed` : "None ahead", detail: passed ? "nothing else ahead" : "no dates ahead", tone: passed ? "alert" : "", open: "openDeadlines", passed };
    const n = gapDays(e.date, d.today);
    return { id: "next", label: "Next date", date: e.date, days: n, passed,
      value: n === 0 ? "Today" : n === 1 ? "Tomorrow" : `In ${n} days`,
      detail: `${shortDate(e.date)}: ${clip(e.title)}${passed ? ` · ${passed} passed` : ""}`,
      tone: passed || n === 0 ? "alert" : n <= 7 ? "warn" : "", open: "openDeadlines" };
  }

  /** What needs the person: the Waiting on you list, counted */
  function waiting(caseData, now) {
    const s = lib("waiting-on-you").summary(caseData, { now, days: 7 });
    const first = s.groups[0] && s.groups[0].lines[0];
    return { id: "waiting", label: "Waiting on you", count: s.total, urgent: s.urgent, value: s.total ? String(s.total) : "Nothing",
      detail: !s.total ? "you are caught up" : s.urgent ? `${s.urgent} pressing · ${clip(first.title, 48)}` : clip(first.title, 60),
      tone: s.urgent ? "alert" : s.total ? "warn" : "", open: "openWaitingOnYou" };
  }

  /** Notes written today (Testify), and when the last one was */
  function notes(caseData, now) {
    const T = lib("testify"), today = stamp(now).slice(0, 10);
    const all = (Array.isArray(caseData && caseData.testify) ? caseData.testify : []).filter(n => n && !n.archived);
    const mine = all.filter(n => T.dayOf(n) === today);
    const last = all.map(n => str(n.at || n.createdAt)).sort().pop() || "";
    const lastDay = last.slice(0, 10);
    return { id: "notes", label: "Notes today", count: mine.length, total: all.length, value: String(mine.length),
      detail: !all.length ? "nothing written down yet" : mine.length ? `${plural(all.length, "note")} in all` : `last one ${lastDay === today ? "today" : shortDate(lastDay)}`,
      tone: "", open: "openTestify" };
  }

  /** The documents, and how many readings on them nobody has checked */
  function papers(caseData) {
    const n = Array.isArray(caseData && caseData.documents) ? caseData.documents.length : 0;
    const c = safe(() => lib("to-check").counts(caseData), { toCheck: 0 });
    return { id: "papers", label: "Documents", count: n, toCheck: c.toCheck || 0, value: String(n),
      detail: c.toCheck ? `${plural(c.toCheck, "reading")} to check` : n ? "nothing to check" : "none added yet",
      tone: c.toCheck ? "warn" : "", open: c.toCheck ? "openToCheck" : "" };
  }

  const GAUGES = [clock, next, waiting, notes, papers];
  /** { at, gauges: [{ id, label, value, detail, tone: "" | "on" | "warn" | "alert", open }] }. A gauge that can't be read is left out. */
  function build(caseData, { now = new Date() } = {}) {
    const data = caseData || {};
    return { at: stamp(now), gauges: GAUGES.map(g => safe(() => g(data, now), null)).filter(Boolean) };
  }
  /** One line a reading, for the agent */
  function text(caseData, opts = {}) {
    return build(caseData, opts).gauges.map(g => `${g.label}: ${g.value}${g.detail ? ` (${g.detail})` : ""}`).join("\n");
  }

  return { build, text, stamp };
});
