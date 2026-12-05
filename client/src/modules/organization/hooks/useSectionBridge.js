import { useEffect, useRef } from "react";

// Connects a section form to the profile shell (CompanyProfile.jsx):
//   - reports whether the form has unsaved changes
//   - registers save/cancel so the shell's header buttons call them
// save() must resolve to the updated company, or throw to keep the form dirty.
export default function useSectionBridge({ dirty, save, cancel, setDirty, registerActions }) {
  const latest = useRef({ save, cancel });

  useEffect(() => {
    latest.current = { save, cancel };
  });

  useEffect(() => {
    setDirty(dirty);
  }, [dirty, setDirty]);

  useEffect(() => {
    registerActions({
      save: () => latest.current.save(),
      cancel: () => latest.current.cancel(),
    });
    return () => registerActions(null);
  }, [registerActions]);
}
