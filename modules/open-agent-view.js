// Function Module: watching an assistant work. Two things for the Claude Code link (claude-code-link.js):
// - showClaudeCall(id): one call's details in a window: what it asked for, the pages it looked at, what came back and
//   each thing it changed, before and after, with Show to go to the fact, request or exhibit on the workspace.
// - openAgentView(): a window of its own (/agent-view, agent-view-screen.js) that shows every call as it happens,
//   with the page being looked at, sent over a BroadcastChannel in this browser. Nothing leaves the computer.
// The logic (what changed, which pages) is AgentWatch (agent-watch.js).

var agentViewBus = null;
const AGENT_VIEW_CHANNEL = "supersuit-agent-view";
const AGENT_VIEW_MAX_IMAGE = 1500000;   // characters of one page image sent to the window

/** The page a citation names, for the page viewer: { kind, index, page (0-based), label } or null */
function agentViewPage(cite) {
  const t = ExhibitRef.resolve(caseData, String(cite || ""));
  if (!t) return null;
  const src = pageViewerSource(t.kind, t.index);
  const count = src && src.pages ? src.pages.length : 0;
  const page = Math.max(0, Math.min(count - 1, Number(t.page) || 0));
  return count ? { kind: t.kind, index: t.index, page, label: String(cite), data: src.pages[page] } : null;
}

/** Opens a cited page in the page viewer (the chips in a call's details) */
window.showAgentPage = function showAgentPage(cite) {
  const p = agentViewPage(cite);
  if (!p) { notify(`No page here is cited as "${cite}".`, "info"); return; }
  openPageViewer(p.kind, p.index, p.page);
};

/** Goes to what a call changed on the workspace: the fact, the request, the exhibit or the case details box */
window.showAgentChange = async function showAgentChange(callId, n) {
  const call = claudeCodeLink.calls.find(c => c.id === callId);
  const change = call && call.changes && call.changes[n];
  if (!change) return;
  if (change.what === "removed" || !change.area) { notify(change.what === "removed" ? "It was removed, so there is nothing to show. Undo beside the call puts it back." : "This part of the case has no place on the workspace to show.", "info"); return; }
  document.querySelectorAll("dialog.app-dialog[open]").forEach(d => { if (d.querySelector(".agent-call")) d.close(); });
  const target = change.area === "exhibits" ? { area: "exhibits", doc: change.index }
    : change.area === "caseInfo" ? { area: "caseInfo", field: change.field || "" }
    : { area: change.area, index: change.index };
  if (target.area === "timeline" && typeof sideFilters === "object") sideFilters.timeline = "all";
  await goToSearchResult({ target }, "");
};

const agentCallState = c => (c.state === "running" ? "running" : c.state === "error" ? "failed" : "done");

/** One change as HTML: the item, then each field before and after */
function agentChangeHtml(c, callId, n) {
  const fields = (c.fields || []).map(f => `
      <div class="agent-field">
        ${f.name ? `<div class="agent-field-name">${esc(f.name)}</div>` : ""}
        <div class="agent-before"><span class="agent-tag">Before</span> ${f.before ? esc(f.before) : `<span class="muted">(empty)</span>`}</div>
        <div class="agent-after"><span class="agent-tag">After</span> ${f.after ? esc(f.after) : `<span class="muted">(empty)</span>`}</div>
      </div>`).join("");
  return `<li class="agent-change is-${esc(c.what)}">
      <div class="agent-change-head"><strong>${esc(c.label)}</strong> <span class="agent-what">${esc(c.what)}</span>
        ${c.what !== "removed" && c.area ? `<button type="button" class="btn btn-small" onclick="showAgentChange('${esc(callId)}', ${n})">Show</button>` : ""}</div>
      ${c.words ? `<div class="agent-words">${esc(c.words)}</div>` : ""}
      ${fields}
    </li>`;
}

/** A call's details: what it asked for, what it looked at, what came back and what it changed */
window.showClaudeCall = function showClaudeCall(id) {
  const c = claudeCodeLink.calls.find(x => x.id === id);
  if (!c) { notify("That call is no longer in the list (it keeps the last 60).", "info"); return; }
  const content = document.createElement("div");
  content.className = "agent-call";
  const changes = c.changes || [];
  content.innerHTML = `
    <p class="agent-call-line"><span class="agent-state is-${esc(c.state)}">${esc(agentCallState(c))}</span> ${esc(claudeAppLabel(c.app))} · ${esc(new Date(c.at).toLocaleTimeString())}${c.ms != null ? ` · ${esc((c.ms / 1000).toFixed(1))} s` : ""}</p>
    <p class="agent-headline">${esc(c.headline || c.name)}</p>
    ${c.note ? `<p class="agent-note">${esc(c.note)}</p>` : ""}
    ${(c.pages || []).length ? `<p class="agent-pages">Pages it named: ${c.pages.map(p => `<button type="button" class="btn btn-small" onclick="showAgentPage(this.dataset.cite)" data-cite="${esc(p)}">${esc(p)}</button>`).join(" ")}</p>` : ""}
    <h3 class="agent-heading">What it changed</h3>
    ${changes.length ? `<ol class="agent-changes">${changes.map((ch, n) => agentChangeHtml(ch, c.id, n)).join("")}</ol>${c.moreChanges ? `<p class="muted">And ${c.moreChanges} more.</p>` : ""}`
      : `<p class="muted">${c.state === "running" ? "Still running." : c.changes ? "Nothing in the case changed." : "This call only reads; it can't change the case."}</p>`}
    <details class="agent-raw"><summary>What it asked for</summary><pre>${esc(AgentWatch.asText(c.args))}</pre></details>
    <details class="agent-raw"><summary>What came back</summary><pre>${esc(c.result || (c.state === "running" ? "Still running." : ""))}</pre></details>`;
  const actions = [{ label: "Close", value: "close" }];
  if (c.undoAt && !c.undone) actions.unshift({ label: "Undo this change", value: "undo" });
  openDialog({ title: c.name.replace(/_/g, " "), content, actions }).then(v => { if (v === "undo") undoClaudeCall(c.undoAt); });
};

/** What the window is sent for a call: the call, and the first pages it named with their image and words */
function agentViewPayload(c) {
  const pages = (c.pages || []).slice(0, 2).map(cite => {
    const p = agentViewPage(cite);
    if (!p) return { label: cite };
    const img = String((p.data && p.data.imageBase64) || "");
    return { label: cite, image: /^data:image\//.test(img) && img.length <= AGENT_VIEW_MAX_IMAGE ? img : "", text: String((p.data && (p.data.cleanText || p.data.text || p.data.rawText)) || "").slice(0, 1500) };
  });
  return { id: c.id, name: c.name, app: claudeAppLabel(c.app), at: c.at, state: c.state, ms: c.ms, headline: c.headline || c.name, note: c.note || "",
    args: AgentWatch.asText(c.args, 4000), result: String(c.result || "").slice(0, 8000), changes: c.changes || null, moreChanges: c.moreChanges || 0,
    cites: c.pages || [], pages, undone: !!c.undone };
}

function agentViewChannel() {
  if (!agentViewBus && typeof BroadcastChannel === "function") {
    agentViewBus = new BroadcastChannel(AGENT_VIEW_CHANNEL);
    agentViewBus.onmessage = ev => {
      const m = ev.data || {};
      // The window just opened (or was reloaded): everything so far, oldest first
      if (m.type === "hello") {
        agentViewBus.postMessage({ type: "sync", matter: ((document.getElementById("matterTitle") || {}).firstChild || {}).textContent || "", on: claudeCodeLink.on && claudeCodeLink.connected,
          calls: [...claudeCodeLink.calls].reverse().map(agentViewPayload) });
      }
      // Show pressed in the window: the workspace goes there
      if (m.type === "show" && m.call) showAgentChange(m.call, Number(m.change) || 0);
      if (m.type === "page" && m.cite) showAgentPage(m.cite);
    };
  }
  return agentViewBus;
}

/** Sends a call to the window as it starts and again when it ends */
window.agentViewSend = function agentViewSend(call) {
  const bus = agentViewChannel();
  if (!bus) return;
  try { bus.postMessage({ type: "call", call: agentViewPayload(call) }); } catch {}
};

/** Sends an Activity entry to the window: what SuperSuit itself is doing during a call, or a note from the assistant */
window.agentViewLog = function agentViewLog(action, reasoning, call) {
  const bus = agentViewChannel();
  if (!bus) return;
  try { bus.postMessage({ type: "log", at: new Date().toISOString(), action: String(action || ""), text: String(reasoning || "").slice(0, 2000), call: call || "" }); } catch {}
};

/** Opens the agent view in a window of its own */
window.openAgentView = function openAgentView() {
  if (!agentViewChannel()) { notify("This browser can't open the agent view.", "error"); return; }
  const w = window.open("/agent-view", "supersuit-agent-view", "popup,width=620,height=900");
  if (!w) notify("The browser blocked the window. Allow pop-ups for SuperSuit, then press the button again.", "error");
};

window.initAgentView = function initAgentView() { agentViewChannel(); };
