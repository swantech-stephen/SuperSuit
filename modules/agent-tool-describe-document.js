// Agent tool for a document's Description and Summary boxes: the same fields the Edit form on an exhibit, a
// discovery document or the answer saves (save-inline-edit.js, save-answer-details.js). Before this the agent
// could only ask the AI to look at an exhibit again (reanalyze_exhibit); it couldn't correct a description that
// names the wrong exhibit, or give a discovery document one at all.
(function () {
  const clean = (v, max) => String(v == null ? "" : v).replace(/\r\n?/g, "\n").trim().slice(0, max);

  AgentTools.register({
    name: "describe_document",
    description: "Sets a document's description (the short line a person types to say what it is: \"Text messages with the landlord, March 2026\") and, optionally, its summary (the longer account of what its pages show, which the AI analysis otherwise writes). For an exhibit, a discovery document, the answer or the complaint. Use it to fix a wrong, empty or placeholder description, rename or label a document. A description the person wrote is kept unless replace is true.",
    parameters: { type: "object", properties: {
      document: { type: "string", description: "The document's ref from list_documents, e.g. \"Exhibit 3\", \"Discovery 2\" or \"Answer\"." },
      description: { type: "string", description: "The short description, one or two lines." },
      summary: { type: "string", description: "The longer summary of what the pages show. Optional." },
      replace: { type: "boolean", description: "Replace a description the person wrote themselves. Only when they asked." } },
      required: ["document"] },
    edits: true,
    guide: "describe_document sets a document's short description and its longer summary (the Edit form's two boxes); it keeps a description the person wrote unless replace is true. Read the document first and describe only what its pages show.",
    run: async (args, ctx) => {
      const a = args || {};
      const found = DocBrowser.find(caseData, a.document);
      if (!found) return ctx.fail(`No document "${a.document}". Call list_documents for their refs.`);
      const doc = found.doc;
      const has = k => typeof a[k] === "string";
      if (!has("description") && !has("summary")) return ctx.fail("Give a description, a summary, or both.");
      const description = clean(a.description, 600);
      const summary = clean(a.summary, 8000);

      const before = String(doc.userDescription || "").trim();
      // "Imported document: IMG_1234.jpg" is the placeholder an import leaves, not something the person wrote
      const placeholder = !before || /^(?:imported|pdf|answer) document:/i.test(before);
      const changes = {};
      let kept = "";
      if (has("description") && description !== before) {
        if (placeholder || a.replace === true) changes.userDescription = description;
        else kept = `${found.ref} already has a description the person wrote ("${before.slice(0, 120)}"); it was kept. Pass replace: true only if they asked to change it.`;
      }
      if (has("summary") && summary !== String(doc.description || "").trim()) changes.description = summary;
      if (!Object.keys(changes).length) {
        return kept ? ctx.fail(kept) : { result: { ok: true, unchanged: true, document: found.ref }, step: { text: `${found.ref} already says that` } };
      }

      const blocked = ctx.claimEdit();
      if (blocked) return ctx.fail(blocked);
      Object.assign(doc, changes);
      if (typeof saveCaseState === "function") saveCaseState();
      if (typeof renderAll === "function") renderAll();
      const what = Object.keys(changes).map(k => (k === "userDescription" ? "description" : "summary")).join(" and ");
      return {
        result: { ok: true, document: found.ref, changed: what, description: String(doc.userDescription || ""), ...(kept ? { note: kept } : {}) },
        step: { text: `Set the ${what} of ${found.ref}`, ref: found.ref }
      };
    }
  });
})();
