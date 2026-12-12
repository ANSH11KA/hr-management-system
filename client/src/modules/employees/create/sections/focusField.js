import { fieldId } from "../formModel";
import { revealField } from "../../../../components/employeeBackground/revealField";

// Scroll to a field and focus it (after a tab switch has rendered it; a
// field in a closed education tab has its tab opened first).
export const focusField = (path) => {
  revealField(path);
  const go = () => {
    const element = document.getElementById(fieldId(path));
    if (!element) return false;
    element.scrollIntoView({ behavior: "smooth", block: "center" });
    element.focus({ preventScroll: true });
    return true;
  };
  if (!go()) requestAnimationFrame(() => requestAnimationFrame(go));
};
