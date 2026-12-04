import { useCallback, useEffect, useState } from "react";

import api from "../api";
import { getErrorMessage } from "../components/tasks/taskUtils";

/**
 * Help-request flow:
 *   employee asks -> teammate accepts -> reporting manager approves.
 *
 * Functions that submit return "" on success or the error message.
 * `onApproved` runs after a manager approves, so the task list can refresh.
 */
export default function useHelpRequests(onApproved) {
  const [requests, setRequests] = useState([]);
  const [submitting, setSubmitting] = useState(false);

  const fetchRequests = useCallback(async () => {
    try {
      const response = await api.get("/help-requests");

      setRequests(
        response.data?.requests || response.data?.data?.requests || []
      );
    } catch (err) {
      console.error("Help request loading error:", err);
      setRequests([]);
    }
  }, []);

  useEffect(() => {
    fetchRequests();
  }, [fetchRequests]);

  // Teammates (same reporting manager) the employee can ask for help.
  const loadTeamMembers = useCallback(async () => {
    try {
      const response = await api.get("/help-requests/team-members");

      return {
        members: response.data?.members || response.data?.data?.members || [],
        error: "",
      };
    } catch (err) {
      return { members: [], error: getErrorMessage(err) };
    }
  }, []);

  const run = async (call) => {
    try {
      setSubmitting(true);
      await call();
      await fetchRequests();
      return "";
    } catch (err) {
      return getErrorMessage(err);
    } finally {
      setSubmitting(false);
    }
  };

  const createRequest = (payload) =>
    run(() => api.post("/help-requests", payload));

  // decision: "accept" | "decline"
  const respondAsHelper = (id, decision, note) =>
    run(() =>
      api.patch(`/help-requests/${id}/helper-response`, { decision, note })
    );

  // decision: "approve" | "reject"
  const respondAsManager = async (id, decision, note) => {
    const message = await run(() =>
      api.patch(`/help-requests/${id}/manager-response`, { decision, note })
    );

    if (!message && decision === "approve") onApproved?.();

    return message;
  };

  const cancelRequest = (id) =>
    run(() => api.patch(`/help-requests/${id}/cancel`));

  return {
    requests,
    submitting,
    loadTeamMembers,
    createRequest,
    respondAsHelper,
    respondAsManager,
    cancelRequest,
  };
}
