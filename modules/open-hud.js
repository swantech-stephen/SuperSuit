// Function Module: the HUD on the screen (heads-up display). A slim strip along the bottom that stays put while
// the person works: the readings from hud.js, a box to jot a note (a Testify note) and the clock's next punch (the
// Work hours clock). Every reading is a button that opens its window. Pop out puts the same strip in a small
// window that stays on top of other programs, where the browser can (Chrome, Edge). Off until turned on with the
// HUD button or Alt+H; the choice is remembered on this computer.
window.HUD_KEY = "opencase.hud";
// Where the strip is drawn: this page, or the pop-out window while it is open
window.hudWindow = null;

window.hudIsOn = function hudIsOn() {
  try { return localStorage.getItem(HUD_KEY) === "1"; } catch (_) { return false; }
};
window.hudCanPopOut = function hudCanPopOut() { return "documentPictureInPicture" in window; };

window.hudBox = function hudBox() {
  const doc = hudWindow ? hudWindow.document : document;
  let box = doc.getElementById("hud");
  if (!box) {
    box = doc.createElement("aside");
    box.id = "hud";
    box.className = "hud";
    box.setAttribute("aria-label", "Heads-up display");
    doc.body.appendChild(box);
    // one listener for the strip: it works the same in the pop-out window, where this page's functions aren't
    box.addEventListener("click", ev => {
      const b = ev.target.closest("[data-hud]");
      if (!b) return;
      const act = b.dataset.hud, arg = b.dataset.arg || "";
      if (act === "open" && typeof window[arg] === "function") { window.focus(); window[arg](); }
      else if (act === "punch") hudPunch(arg);
      else if (act === "note") hudSaveNote();
      else if (act === "pop") hudPopOut();
      else if (act === "dock") hudWindow?.close();
      else if (act === "off") toggleHud(false);
    });
    box.addEventListener("keydown", ev => {
      if (ev.key === "Enter" && ev.target.id === "hudNote") { ev.preventDefault(); hudSaveNote(); }
    });
  }
  return box;
};

window.renderHud = function renderHud() {
  const btn = document.getElementById("hudBtn");
  const on = hudIsOn() && !!window.caseData;
  if (btn) btn.setAttribute("aria-pressed", String(on));
  document.body.classList.toggle("hud-on", on && !hudWindow);
  if (!on) {
    document.getElementById("hud")?.remove();
    if (hudWindow) { const w = hudWindow; hudWindow = null; w.close(); }
    return;
  }
  const box = hudBox(), e = esc, popped = !!hudWindow;
  const h = Hud.build(caseData), clock = h.gauges.find(g => g.id === "clock");
  const keep = box.querySelector("#hudNote"), draft = keep ? keep.value : "", focused = keep && box.ownerDocument.activeElement === keep;
  const PUNCH = CompanionApps.CLOCK.PUNCHES;
  box.classList.toggle("hud-popped", popped);
  box.innerHTML = `
    <div class="hud-gauges" role="group" aria-label="Readings">${h.gauges.map(g => `
      <${g.open ? `button type="button" data-hud="open" data-arg="${e(g.open)}" title="${e(`${g.label}: open`)}"` : "div"} class="hud-gauge${g.tone ? ` is-${g.tone}` : ""}" data-gauge="${e(g.id)}">
        <span class="hud-label">${e(g.label)}</span><span class="hud-value">${e(g.value)}</span><span class="hud-detail">${e(g.detail || "")}</span>
      </${g.open ? "button" : "div"}>`).join("")}
    </div>
    <div class="hud-quick">
      <input id="hudNote" class="field-input" maxlength="2000" placeholder="Jot it down, then Enter" aria-label="Jot a note down (kept in Testify with the time)">
      <button type="button" class="btn" data-hud="note">Save note</button>
      ${clock ? clock.punches.map(p => `<button type="button" class="btn${p === "in" ? " btn-primary" : ""}" data-hud="punch" data-arg="${p}">${e(PUNCH[p])}</button>`).join("") : ""}
      ${popped ? `<button type="button" class="btn hud-tool" data-hud="dock" title="Put the HUD back on the page">Put back</button>`
        : hudCanPopOut() ? `<button type="button" class="btn hud-tool" data-hud="pop" title="A small window that stays on top of your other programs">Pop out</button>` : ""}
      <button type="button" class="btn hud-tool" data-hud="off" title="Turn the HUD off (Alt+H turns it back on)" aria-label="Turn the HUD off">×</button>
    </div>`;
  const area = box.querySelector("#hudNote");
  area.value = draft;
  if (focused) area.focus();
};

/** Turns the HUD on or off (or flips it), remembers the choice and says which it is now */
window.toggleHud = function toggleHud(on) {
  const next = typeof on === "boolean" ? on : !hudIsOn();
  try { next ? localStorage.setItem(HUD_KEY, "1") : localStorage.removeItem(HUD_KEY); } catch (_) {}
  renderHud();
  return next;
};

/** Saves what is in the HUD's box as a Testify note. Returns the note, or null when the box is empty. */
window.hudSaveNote = async function hudSaveNote() {
  const area = hudBox().querySelector("#hudNote");
  const text = area ? area.value.trim() : "";
  if (!text) { area?.focus(); return null; }
  checkpointCase("adding a note");
  const out = await addTestifyNote({ text });
  if (out.error) { notify(out.error, "error"); return null; }
  area.value = "";
  window.renderRecordsHome?.();
  renderHud();
  notify("Saved to Testify.", "success");
  return out.note;
};

/** Punches the Work hours clock now: in, break, back or out. Returns the punch, or null when it was refused. */
window.hudPunch = function hudPunch(punch) {
  checkpointCase("a clock punch");
  const out = WorkClock.addPunch(caseData, { at: Hud.stamp(new Date()), punch, job: "" });
  if (out.error) { notify(out.error, "error"); return null; }
  saveCaseState();
  window.renderRecordsHome?.();
  renderHud();
  notify(`${CompanionApps.CLOCK.PUNCHES[punch]} at ${out.punch.at.slice(11, 16)}.`, "success");
  return out.punch;
};

/** Moves the strip into a small window that stays on top (Document Picture-in-Picture). False where the browser can't. */
window.hudPopOut = async function hudPopOut() {
  if (!hudCanPopOut() || hudWindow) return false;
  let w;
  try { w = await documentPictureInPicture.requestWindow({ width: 340, height: 460 }); }
  catch (_) { notify("The browser didn't open the window. Press Pop out again.", "error"); return false; }
  const root = document.documentElement;
  for (const a of root.attributes) w.document.documentElement.setAttribute(a.name, a.value);
  w.document.title = "SuperSuit HUD";
  const link = w.document.createElement("link");
  link.rel = "stylesheet";
  link.href = new URL("style.css", location.href).href;
  w.document.head.appendChild(link);
  w.document.body.className = "hud-window";
  document.getElementById("hud")?.remove();
  hudWindow = w;
  w.addEventListener("pagehide", () => { if (hudWindow === w) { hudWindow = null; renderHud(); } });
  renderHud();
  return true;
};
