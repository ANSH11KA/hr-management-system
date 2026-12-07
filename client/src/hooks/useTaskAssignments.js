import { useCallback, useEffect, useState } from "react";

import api from "../api";
import { getErrorMessage } from "../components/tasks/taskUtils";

// Server-side filters for GET /task-assignments ("All" or "" = not set).
const toParams = (filters = {}) => {
  const params = {};
  if (filters.status && filters.status !== "All") params.status = filters.status;
  if (filters.priority && filters.priority !== "All") params.priority = filters.priority;
  if (filters.view && filters.view !== "all") params.view = filters.view;
  if (filters.overdue) params.overdue = "true";
  if (filters.employee) params.employee = filters.employee;
  return params;
};

/**
 * Handles all API calls and server state for the Tasks page.
 *
 * Functions that submit a form return an empty string on success, or the
 * error message on failure, so the modal that called them can show it.
 */
export default function useTaskAssignments(canAssignOthers, filters) {
  const [tasks, setTasks] = useState([]);
  const [total, setTotal] = useState(0);
  const [employees, setEmployees] = useState([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const paramsKey = JSON.stringify(toParams(filters));

  // ---------- fetch task assignments ----------

  const applyResult = useCallback((data) => {
    const assignments = data?.assignments || [];
    setTasks(assignments);
    setTotal(data?.total ?? assignments.length);
    setError("");
  }, []);

  const fetchTasks = useCallback(
    async (showLoader = true) => {
      if (showLoader) setLoading(true);
      else setRefreshing(true);
      try {
        const { data } = await api.get("/task-assignments", { params: JSON.parse(paramsKey) });
        applyResult(data);
      } catch (err) {
        setError(getErrorMessage(err));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [paramsKey, applyResult]
  );

  // ---------- fetch employees (for assigning and the employee filter) ----------

  // The list loads again whenever the filters change.
  useEffect(() => {
    let ignore = false;
    api
      .get("/task-assignments", { params: JSON.parse(paramsKey) })
      .then(({ data }) => !ignore && applyResult(data))
      .catch((err) => !ignore && setError(getErrorMessage(err)))
      .finally(() => !ignore && setLoading(false));
    return () => {
      ignore = true;
    };
  }, [paramsKey, applyResult]);

  // Paginated: { items: [...], pagination: {...} }; HR sees everyone, a
  // manager their team. Active and probation employees only.
  useEffect(() => {
    if (!canAssignOthers) return undefined;
    let ignore = false;
    api
      .get("/employees", { params: { page: 1, limit: 100 } })
      .then(({ data }) => {
        if (ignore) return;
        const list = (Array.isArray(data) && data) || (Array.isArray(data?.items) && data.items) || [];
        setEmployees(
          list.filter(
            (employee) =>
              employee?._id && ["active", "probation"].includes(employee.employmentStatus || "active") && employee.user?.isActive !== false
          )
        );
      })
      .catch((err) => !ignore && setError(getErrorMessage(err)));
    return () => {
      ignore = true;
    };
  }, [canAssignOthers]);

  // Runs a request; "" on success or the error message.
  const submit = async (call, message) => {
    try {
      setSubmitting(true);
      setError("");
      setSuccess("");
      await call();
      if (message) setSuccess(message);
      await fetchTasks(false);
      return "";
    } catch (err) {
      return getErrorMessage(err);
    } finally {
      setSubmitting(false);
    }
  };

  const createTask = (payload) => submit(() => api.post("/task-assignments", payload), "Task created.");

  const updateProgress = (taskId, payload) =>
    submit(() => api.patch(`/task-assignments/${taskId}/progress`, payload), "Task progress updated.");

  const deactivateTask = async (task) => {
    if (!window.confirm(`Deactivate "${task.title}"?`)) return;
    const message = await submit(() => api.patch(`/task-assignments/${task._id}/deactivate`), "Task deactivated.");
    if (message) setError(message);
  };

  // ---------- breakdown (updated by TaskBreakdownModal) ----------

  const applyBreakdown = (taskId, breakdown, message) => {
    setTasks((prev) => prev.map((task) => (task._id === taskId ? { ...task, breakdown } : task)));
    if (message) setSuccess(message);
  };

  return {
    tasks,
    total,
    employees,
    loading,
    refreshing,
    submitting,
    error,
    success,
    setError,
    setSuccess,
    fetchTasks,
    createTask,
    updateProgress,
    deactivateTask,
    applyBreakdown,
  };
}
