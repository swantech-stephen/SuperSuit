// Function Module: Today, at the top of a records matter's Overview. The two things done every day, with no window
// to open: jot something down (a Testify note, the same note the Testify window and the phone app make) and clock
// in or out (a punch in the Work hours clock, the same punch its window and phone app make). Drawn by
// renderRecordsHome into #recordsToday.
window.todayStripNow = function todayStripNow() {
  const d = new Date(), p = n => String(n).padStart(2, "0");
  return `${DiscoveryResponse.todayIso(d)}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

/** The matter's notes, read without making the list (drawing must leave the matter as it was) */
window.todayStripNotes = function todayStripNotes() { return Array.isArray(caseData && caseData.testify) ? caseData.testify : []; };

window.renderTodayStrip = function renderTodayStrip() {
  const box = document.getElementById("recordsToday");
  if (!box) return;
  if (MatterType.isCourt(caseData || {})) { box.innerHTML = ""; return; }
  const e = esc, now = todayStripNow(), C = CompanionApps.CLOCK, w = WorkClock.read(caseData);
  const sum = C.summary(w.punches, { now, weekStart: w.weekStart });
  const open = C.shifts(w.punches, { now }).shifts.filter(s => s.open).pop();
  const since = open ? open.start.slice(11, 16) : "";
  const state = sum.status === "in" ? `On the clock since ${since}` : sum.status === "break" ? `On a break (clocked in at ${since})` : "Off the clock";
  const buttons = sum.status === "in" ? [["break", "Break"], ["out", "Clock out"]] : sum.status === "break" ? [["back", "Back from break"], ["out", "Clock out"]] : [["in", "Clock in"]];
  const when = n => String(n.at || n.createdAt || "");
  const notes = todayStripNotes().filter(n => !n.archived).slice().sort((a, b) => when(b).localeCompare(when(a))).slice(0, 3);
  // This week, a day to a cell: the hours worked and the notes written, so a gap shows
  const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], today = now.slice(0, 10), first = C.weekOf(today, w.weekStart);
  const shifts = C.shifts(w.punches, { now }).shifts, all = todayStripNotes().filter(n => !n.archived);
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(`${first}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + i);
    const day = d.toISOString().slice(0, 10);
    return { day, name: DAY[d.getUTCDay()], num: Number(day.slice(8)), hours: C.hours(shifts.filter(s => s.day === day).reduce((n, s) => n + s.minutes, 0)), notes: all.filter(n => Testify.dayOf(n) === day).length };
  });
  const jobKeep = box.querySelector("#recordsTodayJob");
  const job = jobKeep ? jobKeep.value : "";
  const keep = box.querySelector("#recordsTodayNote");
  const draft = keep ? keep.value : "", focused = keep && document.activeElement === keep;
  box.innerHTML = `
    <div class="rt-card rt-note">
      <label for="recordsTodayNote" class="rt-label">Jot it down</label>
      <textarea id="recordsTodayNote" class="field-input" rows="2" placeholder="What happened, who said what, what you paid. It is kept with the time."></textarea>
      <div class="rt-row"><button type="button" class="btn btn-primary" onclick="todayStripSaveNote()">Save note</button>
        <button type="button" class="btn-link" onclick="openTestify()">All notes (${todayStripNotes().length})</button></div>
      ${notes.length ? `<ul class="rt-recent">${notes.map(n => `<li><span class="rt-when">${e(ClerkDates.readable(String(n.at || n.createdAt).slice(0, 10)))}</span> ${e(String(n.text || "").split("\n")[0].slice(0, 90) || "(a picture or file)")}</li>`).join("")}</ul>` : ""}
    </div>
    <div class="rt-card rt-clock">
      <span class="rt-label">Hours</span>
      <p class="rt-state${sum.status === "out" ? "" : " is-on"}">${e(state)}</p>
      ${sum.status === "out" ? `<input id="recordsTodayJob" class="field-input" maxlength="120" placeholder="On what? (optional)" aria-label="What you are working on (optional)">` : open && open.punches[0].job ? `<p class="rt-job">${e(open.punches[0].job)}</p>` : ""}
      <div class="rt-row">${buttons.map(([p, label], i) => `<button type="button" class="btn${i === buttons.length - 1 && sum.status === "out" ? " btn-primary" : ""}" onclick="todayStripPunch('${p}')">${e(label)}</button>`).join("")}</div>
      <p class="rt-sum"><strong>${sum.today}</strong> hours today · <strong>${sum.week}</strong> this week <button type="button" class="btn-link" onclick="openWorkClock()">Time sheet</button></p>
    </div>
    <div class="rt-week" role="group" aria-label="This week">${week.map(d => `<button type="button" class="rt-day${d.day === today ? " is-today" : ""}${d.day > today ? " is-ahead" : ""}" onclick="openTestify({ day: '${d.day}' })" title="${e(ClerkDates.readable(d.day))}: ${d.hours} hours, ${d.notes} ${d.notes === 1 ? "note" : "notes"}. Press for that day's notes.">
        <span class="rt-day-name">${d.name} ${d.num}</span><span class="rt-day-hours">${d.hours ? `${d.hours} h` : "–"}</span><span class="rt-day-notes">${d.notes ? `${d.notes} ${d.notes === 1 ? "note" : "notes"}` : ""}</span></button>`).join("")}</div>`;
  const jobBox = box.querySelector("#recordsTodayJob");
  if (jobBox) jobBox.value = job;
  const area = box.querySelector("#recordsTodayNote");
  area.value = draft;
  if (focused) area.focus();
  area.addEventListener("keydown", ev => { if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); todayStripSaveNote(); } });
};

/** Saves what is in the box as a Testify note. Returns the note, or null when the box is empty. */
window.todayStripSaveNote = async function todayStripSaveNote() {
  const area = document.getElementById("recordsTodayNote");
  const text = area ? area.value.trim() : "";
  if (!text) { notify("Write something first.", "error"); area?.focus(); return null; }
  checkpointCase("adding a note");
  const out = await addTestifyNote({ text });
  if (out.error) { notify(out.error, "error"); return null; }
  area.value = "";
  renderRecordsHome();
  notify("Saved to Testify.", "success");
  return out.note;
};

/** Punches the clock now: in, break, back or out. Returns the punch, or null when it was refused. */
window.todayStripPunch = function todayStripPunch(punch) {
  checkpointCase("a clock punch");
  const job = punch === "in" ? (document.getElementById("recordsTodayJob")?.value || "").trim() : "";
  const out = WorkClock.addPunch(caseData, { at: todayStripNow(), punch, job });
  if (out.error) { notify(out.error, "error"); return null; }
  saveCaseState();
  renderRecordsHome();
  notify(`${CompanionApps.CLOCK.PUNCHES[punch]} at ${out.punch.at.slice(11, 16)}.`, "success");
  return out.punch;
};
