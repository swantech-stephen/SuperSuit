// The agent tool registry: how a feature makes itself available to the chat agent without growing chat-agent.js
// and run-agent-action.js. A feature's agent tool lives in its own module (agent-tool-<feature>.js) and registers
// a definition that calls the same function the feature's button calls, so whatever a person can do from the page
// the agent can do too, and the other way round:
//
//   AgentTools.register({
//     name: "find_responses",
//     description: "…",                 // what the model reads
//     parameters: { type: "object", properties: { … } },
//     edits: true,                        // changes the case: Agent mode only, and it counts against the run's limit
//     guide: "To fill in missing responses, …", // one line added to the agent's instructions
//     run: async (args, ctx) => ({ result, step })   // ctx: { run, caseData, subagent, inPool, claimEdit, fail }
//   });
//
// Read-only tools (edits: false) are offered in Chat mode too. Dual-format, no DOM code (sets window.AgentTools).
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.AgentTools = factory();
})(typeof self !== "undefined" ? self : this, function () {
  const NAME = /^[a-z][a-z0-9_]{1,63}$/;

  function create() {
    const tools = new Map();

    /** Adds (or replaces) a tool. Returns the definition, or throws on a bad one so a mistake shows at once. */
    function register(def) {
      if (!def || !NAME.test(String(def.name || ""))) throw new Error(`Agent tool needs a snake_case name (got "${def && def.name}").`);
      if (typeof def.run !== "function") throw new Error(`Agent tool ${def.name} needs run(args, ctx).`);
      if (!String(def.description || "").trim()) throw new Error(`Agent tool ${def.name} needs a description.`);
      const clean = {
        name: def.name,
        description: String(def.description).trim(),
        parameters: def.parameters && typeof def.parameters === "object" ? def.parameters : { type: "object", properties: {} },
        edits: def.edits !== false,
        subagents: def.subagents !== false,   // false: not offered to subagents (for work that should be done once)
        // Most tools that can change the case also read: with no fields they say where things stand. Such a tool is
        // offered in Ask mode too (#1336). There ctx.claimEdit() refuses, so everything it would change is refused
        // where it already asks before changing. That holds for a tool that asks with claimEdit; one that opens a
        // dialog for the user (subagents: false) or never asks stays Agent-only. reads: false keeps a tool out.
        reads: def.edits !== false && def.reads !== false && def.subagents !== false && (def.reads === true || /\bclaimEdit\b/.test(String(def.run))),
        guide: String(def.guide || "").trim(),
        rules: Array.isArray(def.rules) ? def.rules.map(String) : null,   // court systems whose rules it knows (#772)
        cents: Array.isArray(def.cents) ? def.cents.map(String) : null,   // the names its amounts in cents are under: they go out as dollars
        run: def.run
      };
      tools.set(clean.name, clean);
      return clean;
    }

    /** Takes a tool away again (a connector that was removed or switched off, #1450) */
    const unregister = name => tools.delete(String(name || ""));

    const get = name => tools.get(String(name || "")) || null;
    const has = name => tools.has(String(name || ""));
    const all = () => [...tools.values()];

    const schema = t => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } });

    /**
     * The registered tools' schemas for a run: { read, actions }. Ask mode gets the read-only ones and the ones
     * that read too, with a line saying changes need Agent mode; a subagent doesn't get tools marked subagents: false.
     */
    const ASK_NOTE = " (Ask mode: it can look, not change anything; changes need Agent mode.)";
    function schemas(mode, { subagent = false } = {}) {
      const offered = all().filter(t => !(subagent && !t.subagents));
      const asking = mode !== "agent";
      return {
        read: [...offered.filter(t => !t.edits).map(schema),
          ...(asking ? offered.filter(t => t.edits && t.reads).map(t => schema({ ...t, description: t.description + ASK_NOTE })) : [])],
        actions: asking ? [] : offered.filter(t => t.edits).map(schema)
      };
    }

    /** The registered tools' lines for the agent's instructions. */
    function guideLines(mode = "agent") {
      return all().filter(t => t.guide && (mode === "agent" || !t.edits || t.reads)).map(t => `- ${t.name}: ${t.guide}`);
    }

    /**
     * Runs a registered tool. Edit tools refuse outside Agent mode; a tool's own error comes back as { error } for
     * the model rather than ending the run. Returns { result, step? }.
     */
    /** "No notice undefined." means an argument was left out: say so, and which ones the tool takes */
    // A date a model or an outside AI app gives is text, not a date box's choice, so it can be one the calendar
    // doesn't have (February 30). The tools take a date by its shape, so it is refused here, for every tool.
    const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    function unrealDate(value, depth = 0) {
      if (typeof value === "string") {
        const m = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T ]\d{2}:\d{2})/.exec(value.trim());
        if (!m) return "";
        const y = +m[1], mo = +m[2], d = +m[3];
        if (mo < 1 || mo > 12) return `"${value}" isn't a real date: there is no month ${m[2]}. Give the date again, as YYYY-MM-DD.`;
        const days = new Date(Date.UTC(y, mo, 0)).getUTCDate();
        if (d < 1 || d > days) return `"${value}" isn't a real date: ${MONTH_NAMES[mo - 1]} ${y} has ${days} days. Give the date again, as YYYY-MM-DD.`;
        return "";
      }
      if (!value || typeof value !== "object" || depth > 4) return "";
      for (const v of Array.isArray(value) ? value : Object.values(value)) { const bad = unrealDate(v, depth + 1); if (bad) return bad; }
      return "";
    }

    function missingArg(text, tool) {
      if (!/(^|[\s"'“(])undefined($|[\s"'”).,:;])/.test(text)) return text;
      const names = tool && tool.parameters && tool.parameters.properties ? Object.keys(tool.parameters.properties) : [];
      return `${text.replace(/(^|[\s"'“(])undefined(?=$|[\s"'”).,:;])/g, "$1(not given)")}${tool ? ` An argument was left out.${names.length ? ` This tool takes: ${names.slice(0, 12).join(", ")}.` : ""}` : ""}`;
    }

    // Names a model reaches for that mean the same argument (list_documents answers with "ref", read_pages takes
    // "document"). Small models miss these often.
    const SAME_ARGUMENT = [
      ["document", "doc", "ref", "exhibit", "file", "source"],
      ["query", "q", "words", "search", "find", "terms", "term", "keywords"],
      ["date", "day", "on", "when", "due"],
      ["qty", "quantity", "count", "how_many"],
      ["title", "name", "label"]
    ];

    /** A tool's answer with its money as money. The case keeps amounts in cents, and an answer that says
     *  "expenses": 333415 gets read as $333,415. A tool lists the names its cents are under (cents: ["total", "rent",
     *  "yearly.*"]; "x.*" is every number directly under x) and they go out as "$3,334.15". Makes a copy: the answer
     *  can be the case's own record. */
    function inDollars(value, names) {
      const plain = new Set(names.filter(n => !n.endsWith(".*")));
      const under = new Set(names.filter(n => n.endsWith(".*")).map(n => n.slice(0, -2)));
      const money = n => `${n < 0 ? "-" : ""}$${(Math.abs(n) / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
      const walk = (v, key, all) => {
        if (typeof v === "number") return Number.isFinite(v) && (all || plain.has(key)) ? money(v) : v;
        if (Array.isArray(v)) return v.map(x => walk(x, key, all));
        if (v && typeof v === "object") { const o = {}; Object.keys(v).forEach(k => { o[k] = walk(v[k], k, under.has(key) && typeof v[k] === "number"); }); return o; }
        return v;
      };
      return walk(value, "", false);
    }

    // "1 things waiting on you": a step's count of one reads as one
    const ONE = { things: "thing", items: "item", fields: "field", entries: "entry", records: "record", steps: "step", changes: "change", documents: "document", pages: "page", dates: "date", lines: "line", facts: "fact", events: "event", deadlines: "deadline", suggestions: "suggestion", requests: "request", exhibits: "exhibit", people: "person", values: "value", notes: "note", sales: "sale", matches: "match", results: "result", files: "file" };
    function oneOf(text) {
      return String(text).replace(new RegExp(`(^|[^\\w.,$#-])(\\w+ )?1 (${Object.keys(ONE).join("|")})\\b`, "g"), (m, lead, before, word) =>
        (/^(Exhibit|Document|Pg|Page|No|Discovery|Answer|Count|Step|Request|Interrogatory|Line|Item|Day|Week|Rule|Part|Section|Tab) $/i.test(before || "") ? m : `${lead}${before || ""}1 ${ONE[word]}`));
    }

    /** "Unknown action." names the action given and the ones the tool has */
    function nameActions(text, args, tool) {
      const action = tool && tool.parameters && tool.parameters.properties && tool.parameters.properties.action;
      if (!/^Unknown action\.?$/.test(String(text).trim()) || !action || !Array.isArray(action.enum) || !action.enum.length) return text;
      const given = args && typeof args.action === "string" && args.action.trim() ? ` "${args.action.trim().slice(0, 40)}"` : "";
      return `Unknown action${given}. The actions are: ${action.enum.join(", ")}.`;
    }

    /** An argument under another name for one the tool has, when the tool's own wasn't given, is read as it.
     *  → { args, readAs: ["ref was read as document"] } (args is a copy when anything moved) */
    function adoptArgs(args, parameters) {
      const known = parameters && parameters.properties ? Object.keys(parameters.properties) : [];
      if (!known.length || !args || typeof args !== "object" || Array.isArray(args)) return { args, readAs: [] };
      const out = { ...args }, readAs = [];
      Object.keys(args).forEach(k => {
        if (known.includes(k)) return;
        const group = SAME_ARGUMENT.find(g => g.includes(k));
        const to = group && known.find(n => group.includes(n) && (out[n] === undefined || out[n] === null || out[n] === ""));
        if (!to) return;
        out[to] = out[k];
        delete out[k];
        readAs.push(`${k} was read as ${to}`);
      });
      // and inside an argument that is itself a set of named values (add: { name, date } for { title, due })
      known.forEach(k => {
        const inner = parameters.properties[k];
        if (!inner || !inner.properties || !out[k] || typeof out[k] !== "object" || Array.isArray(out[k])) return;
        const sub = adoptArgs(out[k], inner);
        if (!sub.readAs.length) return;
        out[k] = sub.args;
        sub.readAs.forEach(r => readAs.push(`${k}.${r.replace(" was read as ", ` was read as ${k}.`)}`));
      });
      return { args: readAs.length ? out : args, readAs };
    }

    /** An argument the tool doesn't have ("page" for a tool with none) is dropped without a word: say so in the result */
    function noteArgs(result, args, parameters) {
      const known = parameters && parameters.properties ? Object.keys(parameters.properties) : null;
      // A tool that lists no arguments may simply not have written them down
      if (!known || !known.length || !result || typeof result !== "object" || Array.isArray(result) || !args || typeof args !== "object") return result;
      const extra = Object.keys(args).filter(k => !known.includes(k));
      if (!extra.length) return result;
      const takes = `This tool takes: ${known.slice(0, 12).join(", ")}.`;
      if (typeof result.error === "string") { if (!result.error.includes("This tool takes")) result.error = `${result.error} ${takes} (Not one of them: ${extra.slice(0, 6).join(", ")}.)`; }
      else {
        // first in the answer, where it is read: a call that meant to add something and named the wrong arguments
        // otherwise looks like it worked
        const rest = { ...result };
        Object.keys(result).forEach(k => { delete result[k]; });
        result.ignoredArguments = `${extra.slice(0, 6).join(", ")} ${extra.length === 1 ? "isn't an argument" : "aren't arguments"} of this tool, so ${extra.length === 1 ? "it was" : "they were"} left out. ${takes}`;
        Object.assign(result, rest);
      }
      return result;
    }

    async function call(name, rawArgs, ctx = {}) {
      const tool = get(name);
      if (!tool) return { result: { error: `Unknown tool ${name}.` } };
      if (tool.edits && !tool.reads && ctx.run && ctx.run.mode !== "agent") {
        return { result: { error: "Actions are only available in Agent mode. Ask the user to switch the chat to Agent." } };
      }
      let args = rawArgs;
      if (typeof args === "string") { try { args = JSON.parse(args || "{}"); } catch { return { result: { error: "The arguments weren't valid JSON." } }; } }
      const badDate = unrealDate(args);
      if (badDate) return { result: { error: badDate } };
      const adopted = adoptArgs(args, tool.parameters);
      args = adopted.args;
      try {
        const out = await tool.run(args && typeof args === "object" ? args : {}, ctx);
        if (!out || typeof out !== "object") return { result: { ok: true } };
        // A step given as plain text is the step's text
        if (typeof out.step === "string") out.step = out.step.trim() ? { text: out.step } : undefined;
        // A tool that knows only some court systems' rules says when it is showing the federal ones instead (#772)
        if (Array.isArray(tool.rules) && out.result && typeof out.result === "object" && !Array.isArray(out.result)) {
          const RS = typeof module === "object" && module.exports ? require("./rule-source") : self.RuleSource;
          const cd = ctx.caseData || (typeof caseData !== "undefined" ? caseData : null);
          const n = RS && cd ? RS.note(cd, tool.rules) : "";
          if (n) out.result.rulesNote = n;
        }
        const shaped = "result" in out || "step" in out ? out : { result: out };
        if (shaped.result && typeof shaped.result === "object" && typeof shaped.result.error === "string") {
          shaped.result.error = nameActions(missingArg(shaped.result.error, tool), args, tool);
          if (shaped.step && typeof shaped.step.text === "string") shaped.step.text = nameActions(missingArg(shaped.step.text), args, tool);
        }
        if (shaped.step && typeof shaped.step.text === "string") shaped.step.text = oneOf(shaped.step.text);
        if (Array.isArray(tool.cents) && tool.cents.length && shaped.result && typeof shaped.result === "object") shaped.result = inDollars(shaped.result, tool.cents);
        noteArgs(shaped.result, args, tool.parameters);
        if (adopted.readAs.length && shaped.result && typeof shaped.result === "object" && !Array.isArray(shaped.result)) shaped.result.readAs = `${adopted.readAs.join("; ")}.`;
        return shaped;
      } catch (err) {
        return { result: { error: err && err.message ? err.message : String(err) } };
      }
    }

    return { unrealDate, register, unregister, get, has, all, schemas, guideLines, call, missingArg, noteArgs, adoptArgs, oneOf, inDollars };
  }

  const shared = create();
  return { create, unrealDate: shared.unrealDate, register: shared.register, unregister: shared.unregister, get: shared.get, has: shared.has, all: shared.all, schemas: shared.schemas, guideLines: shared.guideLines, call: shared.call, missingArg: shared.missingArg, noteArgs: shared.noteArgs, adoptArgs: shared.adoptArgs, oneOf: shared.oneOf, inDollars: shared.inDollars };
});
