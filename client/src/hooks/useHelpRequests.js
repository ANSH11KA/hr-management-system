import { useCallback, useEffect, useState } from "react";

import api from "../api";
import { getErrorMessage } from "../components/tasks/taskUtils";

/**
 * Help-request flow:
 *   requester asks -> helper accepts or declines -> a reviewer approves
 *   where needed (the helper's manager, or HR) -> the helper reports
 *   progress -> completed.
 *
 * Each request comes with what the viewer may do (canHelperRespond,
 * canManagerRespond, canProgress, canCancel, canRevoke).
 * Functions that submit return "" on success or the error message.
 * `onTaskChanged` runs when helper access to a task changes.
 */
export default function useHelpRequests(onTaskChanged, enabled = true) {
  const [requests, setRequests] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!enabled) return undefined;
    let ignore = false;
    api
      .get("/help-requests")
      .then((response) => {
        if (!ignore) setRequests(response.data?.requests || []);
      })
      .catch((err) => {
        console.error("Help request loading error:", err);
        if (!ignore) setRequests([]);
      });
    return () => {
      ignore = true;
    };
  }, [enabled, reload]);

  const refresh = useCallback(() => setReload((n) => n + 1), []);

  // People the employee can ask, each marked sameTeam / needsReview.
  const loadTeamMembers = useCallback(async () => {
    try {
      const response = await api.get("/help-requests/team-members");
      return { members: response.data?.members || response.data?.employees || [], error: "" };
    } catch (err) {
      return { members: [], error: getErrorMessage(err) };
    }
  }, []);

  const run = async (call, changesTask = false) => {
    try {
      setSubmitting(true);
      await call();
      refresh();
      if (changesTask) onTaskChanged?.();
      return "";
    } catch (err) {
      return getErrorMessage(err);
    } finally {
      setSubmitting(false);
    }
  };

  const createRequest = (payload) => run(() => api.post("/help-requests", payload));

  // decision: "accepted" | "declined" (accepting without a review adds the
  // helper to the task straight away)
  const respondAsHelper = (id, decision, note) =>
    run(() => api.patch(`/help-requests/${id}/helper-response`, { decision, note }), decision === "accepted");

  // decision: "approved" | "rejected"
  const respondAsManager = (id, decision, note) =>
    run(() => api.patch(`/help-requests/${id}/manager-response`, { decision, note }), decision === "approved");

  // progress 0..100 (100 completes), hours spent, note
  const updateProgress = (id, payload) => run(() => api.patch(`/help-requests/${id}/progress`, payload));

  const cancelRequest = (id) => run(() => api.patch(`/help-requests/${id}/cancel`), true);

  const revokeRequest = (id, note) => run(() => api.patch(`/help-requests/${id}/revoke`, { note }), true);

  return {
    requests,
    submitting,
    refresh,
    loadTeamMembers,
    createRequest,
    respondAsHelper,
    respondAsManager,
    updateProgress,
    cancelRequest,
    revokeRequest,
  };
}
