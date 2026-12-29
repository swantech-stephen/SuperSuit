// Page script: the agent view window (/agent-view), opened by openAgentView() in open-agent-view.js. Shows each call
// an assistant makes through the Claude Code link as it happens: what it asked for, the page it is looking at, what
// SuperSuit did meanwhile, what came back and each change before and after. It gets everything from the workspace
// over a BroadcastChannel in this browser and sends back only "show me this" presses. Not imported in
// modules/index.js.
(function () {
  const esc = v => String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const $ = id => document.getElementById(id);
  const bus = typeof BroadcastChannel === "function" ? new BroadcastChannel("supersuit-agent-view") : null;
  const calls = new Map();   // id → call, with .logs
  const order = [];          // ids, oldest first
  const loose = [];          // Activity entries outside any call
  const open = new Set();    // ids the person opened
  let shown = "";            // the call in the top pane
  const time = at => new Date(at).toLocaleTimeString();
  const state = c => (c.state === "running" ? "running" : c.state === "error" ? "failed" : "done");

  function changeHtml(ch, id, n) {
    const fields = (ch.fields || []).map(f => `<div class="av-field">${f.name ? `<div class="av-field-name">${esc(f.name)}</div>` : ""}
        <div class="av-before"><span class="av-tag">Before</span> ${f.before ? esc(f.before) : "<i>(empty)</i>"}</div>
        <div class="av-after"><span class="av-tag">After</span> ${f.after ? esc(f.after) : "<i>(empty)</i>"}</div></div>`).join("");
    return `<li class="av-change is-${esc(ch.what)}"><div><strong>${esc(ch.label)}</strong> <span class="av-what">${esc(ch.what)}</span>
        ${ch.what !== "removed" && ch.area ? `<button type="button" data-show="${esc(id)}" data-change="${n}">Show in SuperSuit</button>` : ""}</div>
        ${ch.words ? `<div class="av-words">${esc(ch.words)}</div>` : ""}${fields}</li>`;
  }

  function body(c) {
    const changes = c.changes || [];
    return `${(c.cites || []).length ? `<p class="av-cites">Pages: ${c.cites.map(p => `<button type="button" data-cite="${esc(p)}">${esc(p)}</button>`).join(" ")}</p>` : ""}
      ${(c.logs || []).length ? `<ul class="av-logs">${c.logs.map(l => `<li><span class="av-log-time">${esc(time(l.at))}</span> <strong>${esc(l.action)}</strong> ${esc(l.text)}</li>`).join("")}</ul>` : ""}
      <h3>What it changed</h3>
      ${changes.length ? `<ol class="av-changes">${changes.map((ch, n) => changeHtml(ch, c.id, n)).join("")}</ol>${c.moreChanges ? `<p class="av-muted">And ${c.moreChanges} more.</p>` : ""}`
        : `<p class="av-muted">${c.state === "running" ? "Still running." : c.changes ? "Nothing in the case changed." : "This call only reads."}</p>`}
      <h3>What it asked for</h3><pre>${esc(c.args || "")}</pre>
      <h3>What came back</h3><pre>${esc(c.result || (c.state === "running" ? "Still running." : ""))}</pre>`;
  }

  function renderNow() {
    const c = calls.get(shown);
    if (!c) return;
    const pages = (c.pages || []).filter(p => p.image || p.text);
    $("avNow").innerHTML = `<div class="av-now-head"><span class="av-state is-${esc(c.state)}">${esc(state(c))}</span> <strong>${esc(c.headline)}</strong>
        <span class="av-muted">${esc(c.app)} · ${esc(time(c.at))}${c.ms != null ? ` · ${(c.ms / 1000).toFixed(1)} s` : ""}</span></div>
      ${c.note ? `<p class="av-note">${esc(c.note)}</p>` : ""}
      ${pages.length ? `<div class="av-pages">${pages.map(p => `<figure class="av-page"><figcaption>${esc(p.label)}</figcaption>${p.image ? `<img src="${esc(p.image)}" alt="${esc(p.label)}">` : `<pre>${esc(p.text)}</pre>`}</figure>`).join("")}</div>` : ""}`;
  }

  function renderFeed() {
    const all = $("avOpenAll").checked;
    const rows = [...order].reverse().map(id => {
      const c = calls.get(id);
      const n = (c.changes || []).length + (c.moreChanges || 0);
      if (c.name === "working_note") return `<li class="av-call av-said${id === shown ? " is-shown" : ""}" data-id="${esc(id)}"><span class="av-muted">${esc(c.app)} · ${esc(time(c.at))}</span><div class="av-said-text">${esc(c.note || c.headline)}</div>${(c.cites || []).length ? `<p class="av-cites">${c.cites.map(p => `<button type="button" data-cite="${esc(p)}">${esc(p)}</button>`).join(" ")}</p>` : ""}</li>`;
      return `<li class="av-call is-${esc(c.state)}${id === shown ? " is-shown" : ""}" data-id="${esc(id)}">
        <details ${all || open.has(id) ? "open" : ""}><summary><span class="av-state is-${esc(c.state)}">${esc(state(c))}</span> <span class="av-head">${esc(c.headline)}</span>
          <span class="av-muted">${esc(time(c.at))}${c.ms != null ? ` · ${(c.ms / 1000).toFixed(1)} s` : ""}${n ? ` · ${n} change${n === 1 ? "" : "s"}` : ""}${c.undone ? " · undone" : ""}</span>
          ${c.note ? `<span class="av-line">${esc(c.note)}</span>` : ""}</summary>${body(c)}</details></li>`;
    });
    $("avFeed").innerHTML = rows.join("") + loose.slice(-20).reverse().map(l => `<li class="av-loose"><span class="av-log-time">${esc(time(l.at))}</span> <strong>${esc(l.action)}</strong> ${esc(l.text)}</li>`).join("");
    const running = order.filter(id => calls.get(id).state === "running").length;
    const said = order.filter(id => calls.get(id).name === "working_note").length;
    $("avCount").textContent = `${order.length - said} call${order.length - said === 1 ? "" : "s"}${said ? ` · ${said} note${said === 1 ? "" : "s"}` : ""}${running ? ` · ${running} running` : ""}`;
    $("avLive").classList.toggle("is-busy", running > 0);
  }

  function take(c) {
    const had = calls.get(c.id);
    c.logs = had ? had.logs : [];
    if (!had) order.push(c.id);
    calls.set(c.id, c);
    if (($("avFollow").checked || !shown) && (c.name !== "working_note" || (c.pages || []).length || !shown)) shown = c.id;
    if (c.id === shown) renderNow();
    renderFeed();
  }

  if (!bus) { $("avNow").innerHTML = `<p class="av-wait">This browser can't show the agent view.</p>`; return; }
  bus.onmessage = ev => {
    const m = ev.data || {};
    if (m.type === "sync") {
      calls.clear(); order.length = 0;
      if (m.matter) { $("avMatter").textContent = m.matter; document.title = `${m.matter}: agent view`; }
      (m.calls || []).forEach(take);
      if (!order.length) $("avNow").innerHTML = `<p class="av-wait">${m.on ? "Connected. Nothing has been asked yet." : "The Claude Code link is off in SuperSuit. Turn it on there (AI settings → Claude Code)."}</p>`;
    }
    if (m.type === "call" && m.call) take(m.call);
    if (m.type === "log") {
      const c = m.call && calls.get(m.call);
      if (c) { c.logs.push(m); if (c.id === shown) renderNow(); } else loose.push(m);
      renderFeed();
    }
  };
  document.addEventListener("click", ev => {
    const show = ev.target.closest("[data-show]");
    if (show) { bus.postMessage({ type: "show", call: show.dataset.show, change: Number(show.dataset.change) }); return; }
    const cite = ev.target.closest("[data-cite]");
    if (cite) { bus.postMessage({ type: "page", cite: cite.dataset.cite }); return; }
    const row = ev.target.closest(".av-call");
    if (row && ev.target.closest("summary")) {
      const id = row.dataset.id;
      // after the browser has opened or closed it
      setTimeout(() => { if (row.querySelector("details").open) open.add(id); else open.delete(id); }, 0);
      shown = id; $("avFollow").checked = false; renderNow();
      document.querySelectorAll(".av-call").forEach(r => r.classList.toggle("is-shown", r === row));
    }
  });
  $("avOpenAll").addEventListener("change", renderFeed);
  $("avFollow").addEventListener("change", () => { if ($("avFollow").checked && order.length) { shown = order[order.length - 1]; renderNow(); renderFeed(); } });
  bus.postMessage({ type: "hello" });
})();
