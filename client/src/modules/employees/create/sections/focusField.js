import { fieldId } from "../formModel";

// Scroll to a field and focus it (after a tab switch has rendered it).
export const focusField = (path) => {
  const go = () => {
    const element = document.getElementById(fieldId(path));
    if (!element) return false;
    element.scrollIntoView({ behavior: "smooth", block: "center" });
    element.focus({ preventScroll: true });
    return true;
  };
  if (!go()) requestAnimationFrame(() => requestAnimationFrame(go));
};
