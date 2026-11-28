import { useCallback, useEffect, useState } from "react";

import api from "../api";
import { getErrorMessage } from "../components/tasks/taskUtils";

/**
 * Handles all API calls and server state for the Tasks page.
 *
 * Functions that submit a form (createTask, updateProgress) return an
 * empty string on success, or the error message on failure, so the modal
 * that called them can show the error itself.
 */
export default function useTaskAssignments(canAssign) {
  const [tasks, setTasks] = useState([]);
  const [employees, setEmployees] = useState([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // ---------- fetch task assignments ----------

  const fetchTasks = useCallback(async (showLoader = true) => {
    try {
      if (showLoader) {
        setLoading(true);
      } else {
        setRefreshing(true);
      }

      setError("");

      const response = await api.get("/task-assignments");

      const assignments =
        response.data?.assignments || response.data?.data?.assignments || [];

      setTasks(assignments);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // ---------- fetch employees (for assigning) ----------

  const fetchEmployees = useCallback(async () => {
    if (!canAssign) {
      setEmployees([]);
      return;
    }

    try {
      // The employees endpoint is paginated: { items: [...], pagination: {...} }
      const response = await api.get("/employees", {
        params: { page: 1, limit: 100 },
      });

      const payload = response.data;
      const list =
        (Array.isArray(payload) && payload) ||
        (Array.isArray(payload?.items) && payload.items) ||
        (Array.isArray(payload?.employees) && payload.employees) ||
        (Array.isArray(payload?.data?.items) && payload.data.items) ||
        (Array.isArray(payload?.data?.employees) && payload.data.employees) ||
        (Array.isArray(payload?.data) && payload.data) ||
        [];

      // Hide inactive or terminated employees from the assignment list.
      setEmployees(
        list.filter(
          (employee) =>
            employee &&
            employee._id &&
            employee.employmentStatus !== "terminated" &&
            employee.employmentStatus !== "inactive" &&
            employee.user?.isActive !== false
        )
      );
    } catch (err) {
      console.error("Employee loading error:", err);
      setEmployees([]);
      setError(getErrorMessage(err));
    }
  }, [canAssign]);

  useEffect(() => {
    fetchTasks();
    fetchEmployees();
  }, [fetchTasks, fetchEmployees]);

  // ---------- create ----------

  const createTask = async (payload) => {
    try {
      setSubmitting(true);
      setError("");
      setSuccess("");

      await api.post("/task-assignments", payload);

      setSuccess("Task assigned successfully!");
      await fetchTasks(false);

      return "";
    } catch (err) {
      return getErrorMessage(err);
    } finally {
      setSubmitting(false);
    }
  };

  // ---------- update progress ----------

  const updateProgress = async (taskId, payload) => {
    try {
      setSubmitting(true);
      setError("");

      await api.patch(`/task-assignments/${taskId}/progress`, payload);

      setSuccess("Task progress updated successfully!");
      await fetchTasks(false);

      return "";
    } catch (err) {
      return getErrorMessage(err);
    } finally {
      setSubmitting(false);
    }
  };

  // ---------- deactivate ----------

  const deactivateTask = async (task) => {
    const confirmed = window.confirm(
      `Are you sure you want to deactivate "${task.title}"?`
    );

    if (!confirmed) return;

    try {
      setError("");
      setSuccess("");

      await api.patch(`/task-assignments/${task._id}/deactivate`);

      setSuccess("Task deactivated successfully!");
      await fetchTasks(false);
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  // ---------- breakdown (updated by TaskBreakdownModal) ----------

  const applyBreakdown = (taskId, breakdown, message) => {
    setTasks((prev) =>
      prev.map((task) => (task._id === taskId ? { ...task, breakdown } : task))
    );

    if (message) setSuccess(message);
  };

  return {
    tasks,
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
