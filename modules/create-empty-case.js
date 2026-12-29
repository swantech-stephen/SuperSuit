// Function Module: createEmptyCase
// What a new matter starts as: plain records, or the kind this person picked last on this browser (someone who
// keeps lawsuits gets a lawsuit). A matter saved before this, with no type, is still a lawsuit (MatterType.of).
window.NEW_MATTER_TYPE_KEY = "opencase.newMatterType";
window.newMatterType = function newMatterType() {
  let id = "";
  try { id = localStorage.getItem(NEW_MATTER_TYPE_KEY) || ""; } catch {}
  return ["lawsuit", "business", "farm", "personal"].includes(id) ? id : "personal";
};

window.createEmptyCase = function createEmptyCase() {
  const type = newMatterType();
  return {
    ...(type === "lawsuit" ? {} : { matterType: type }),
    stage: "INTAKE",
    partyRole: "PLAINTIFF",
    // Uploaded documents (evidence, the answer, discovery), each tagged with what it is; see case-documents.js
    documents: [],
    documentTags: [],
    timeline: [],
    // Counts: each item is { id, title, description, answer }
    counts: [],
    relief: "",
    arguments: [],
    caseInfo: {
      plaintiff: "",
      defendant: "",
      county: "",
      caseNumber: "",
      judge: "",
      jurisdiction: Jurisdictions.DEFAULT_ID,
      courtType: Jurisdictions.get(Jurisdictions.DEFAULT_ID).defaultCourtType,
      courtDistrict: "",
      filingParty: FILING_PARTY.REPRESENTED,
      counselName: "",
      counselBarNumber: "",
      counselFirm: "",
      filerAddress: "",
      filerPhone: "",
      filerEmail: "",
      serveOnName: "",
      serveOnAddress: ""
    },
    // Discovery sets: each item is { id, text, response }
    interrogatories: [],
    documentRequests: [],
    drafts: []
  };
}
