import { useCallback, useEffect, useRef, useState } from "react";

import { errMsg } from "../../../api";
import { createDraft, saveDraft } from "./employeeCreateService";
import { toDraftData } from "./formModel";

const DELAY_MS = 1500;

// Saves the form as a server-side draft a moment after each change.
// The first save creates the draft (once something has been entered);
// later saves send the revision they started from, and a 409 (the draft
// was saved from another window) stops autosaving until reload.
//
// state.status: idle | pending | saving | saved | error | conflict
export default function useDraftAutosave(form, sectionStatus, { enabled = true, onCreated } = {}) {
  const [state, setState] = useState({ status: "idle", at: null, message: "" });
  const draft = useRef({ id: null, revision: null, saved: "" });
  const busy = useRef(false);
  const again = useRef(false);
  const latest = useRef({ form, sectionStatus, onCreated });
  useEffect(() => {
    latest.current = { form, sectionStatus, onCreated };
  });

  // A loaded draft: start from it without saving it back.
  const adopt = useCallback((id, revision, data) => {
    draft.current = { id, revision, saved: JSON.stringify(data) };
  }, []);

  // One save at a time; a change made while saving is saved right after.
  const save = useCallback(async () => {
    if (busy.current) {
      again.current = true;
      return;
    }
    busy.current = true;
    try {
      do {
        again.current = false;
        const { form: current, sectionStatus: status } = latest.current;
        const data = toDraftData(current);
        const body = JSON.stringify(data);
        if (body === draft.current.saved) break;
        const started = Object.values(status).some((value) => value !== "not_started");
        if (!draft.current.id && !started) break;

        setState((s) => ({ ...s, status: "saving" }));
        try {
          const result = draft.current.id
            ? await saveDraft(draft.current.id, { data, sectionStatus: status, revision: draft.current.revision })
            : await createDraft(data, status);
          const created = !draft.current.id;
          draft.current = { id: result._id, revision: result.revision, saved: body };
          setState({ status: "saved", at: new Date(), message: "" });
          if (created) latest.current.onCreated?.(result._id);
        } catch (error) {
          const conflict = error?.response?.status === 409;
          setState({ status: conflict ? "conflict" : "error", at: null, message: errMsg(error) });
          if (conflict) draft.current.saved = null;
          break;
        }
      } while (again.current);
    } finally {
      busy.current = false;
    }
  }, []);

  const serialized = JSON.stringify(toDraftData(form));
  useEffect(() => {
    if (!enabled || state.status === "conflict" || serialized === draft.current.saved) return undefined;
    const timer = setTimeout(save, DELAY_MS);
    return () => clearTimeout(timer);
  }, [serialized, enabled, save, state.status]);

  return { state, adopt, saveNow: save, draftId: () => draft.current.id, pending: () => serialized !== draft.current.saved };
}
