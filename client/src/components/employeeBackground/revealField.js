// A field inside a tab that isn't open: ask the tab strip to open the
// tab that holds it, before focusing it. path: "education.3.course" or
// "background.education.3.course" (the create form's).
export const REVEAL_EVENT = "hrms:reveal-field";
export const revealField = (path) => {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(REVEAL_EVENT, { detail: String(path || "").replace(/^background\./, "") }));
};
