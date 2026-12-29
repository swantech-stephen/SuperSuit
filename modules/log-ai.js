// Function Module: logAI
window.logAI = function logAI(action, reasoning) {
  const logDiv = document.getElementById("agentLog");
  if (!logDiv) return;
  const entry = document.createElement("div");
  entry.className = action === "Error" ? "log-entry is-error" : "log-entry";
  // Reasoning can be model output or file names, so it is always escaped
  entry.innerHTML = `
    <div class="log-title">${esc(action)}</div>
    <div class="log-reasoning">${esc(reasoning)}</div>
    <div class="log-time">${new Date().toLocaleTimeString(uiLocale())}</div>
  `;
  // During an assistant's call (the Claude Code link), the entry opens that call: what it asked, what it changed
  const call = window.claudeCallNow || "";
  if (call && typeof showClaudeCall === "function") {
    entry.classList.add("is-call");
    entry.tabIndex = 0;
    entry.setAttribute("role", "button");
    entry.title = "See what this call asked for and what it changed";
    const open = () => showClaudeCall(call);
    entry.addEventListener("click", open);
    entry.addEventListener("keydown", ev => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); open(); } });
  }
  logDiv.prepend(entry);
  if (typeof agentViewLog === "function") agentViewLog(action, reasoning, call);
}
