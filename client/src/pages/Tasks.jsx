import { useMemo, useState } from "react";
import { Loader2 } from "lucide-react";

import { useAuth } from "../hooks/useAuth";
import useTaskAssignments from "../hooks/useTaskAssignments";
import useHelpRequests from "../hooks/useHelpRequests";

import TaskHeader from "../components/tasks/TaskHeader";
import TaskAlerts from "../components/tasks/TaskAlerts";
import TaskStats from "../components/tasks/TaskStats";
import TaskFilters from "../components/tasks/TaskFilters";
import TaskList from "../components/tasks/TaskList";
import CreateTaskModal from "../components/tasks/CreateTaskModal";
import UpdateProgressModal from "../components/tasks/UpdateProgressModal";
import TaskBreakdownModal from "../components/tasks/TaskBreakdownModal";
import HelpRequestsPanel from "../components/tasks/help/HelpRequestsPanel";
import HelpRequestModal from "../components/tasks/help/HelpRequestModal";
import { getEmployeeName } from "../components/tasks/taskUtils";

export default function Tasks() {
  const { user } = useAuth();

  const role = user?.role;
  const isAdmin = role === "hr";
  const isManager = role === "manager";
  const isEmployee = role === "employee";

  const canAssign = isAdmin || isManager;
  const canDeactivate = isAdmin || isManager;
  // Employees can create tasks for themselves.
  const canCreate = canAssign || isEmployee;

  const {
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
  } = useTaskAssignments(canAssign);

  // employee asks -> teammate accepts -> manager approves
  const help = useHelpRequests(() => fetchTasks(false));

  // ---------- filters ----------

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [priorityFilter, setPriorityFilter] = useState("All");

  const filteredTasks = useMemo(() => {
    const query = search.toLowerCase();

    return tasks.filter((task) => {
      const matchesSearch =
        task.title?.toLowerCase().includes(query) ||
        task.description?.toLowerCase().includes(query) ||
        getEmployeeName(task.assignedTo).toLowerCase().includes(query);

      const matchesStatus =
        statusFilter === "All" || task.status === statusFilter;

      const matchesPriority =
        priorityFilter === "All" || task.priority === priorityFilter;

      return matchesSearch && matchesStatus && matchesPriority;
    });
  }, [tasks, search, statusFilter, priorityFilter]);

  // ---------- modals ----------

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [progressTask, setProgressTask] = useState(null);
  const [breakdownTaskId, setBreakdownTaskId] = useState(null);
  const [helpTask, setHelpTask] = useState(null);

  // Look the task up by id so the modal always sees the latest data.
  const breakdownTask = tasks.find((t) => t._id === breakdownTaskId) || null;

  const openCreateModal = () => {
    setError("");
    setShowCreateModal(true);
  };

  const openProgressModal = (task) => {
    setError("");
    setProgressTask(task);
  };

  // ---------- render ----------

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="text-center">
          <Loader2 size={36} className="mx-auto animate-spin text-blue-600" />
          <p className="mt-3 text-sm text-slate-500">Loading tasks...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-8">
      <TaskHeader
        isAdmin={isAdmin}
        isManager={isManager}
        canCreate={canCreate}
        createLabel={isEmployee ? "New Task" : "Assign Task"}
        refreshing={refreshing}
        onRefresh={() => fetchTasks(false)}
        onAssign={openCreateModal}
      />

      <TaskAlerts
        error={error}
        success={success}
        onClearError={() => setError("")}
        onClearSuccess={() => setSuccess("")}
      />

      <TaskStats tasks={tasks} />

      <HelpRequestsPanel
        requests={help.requests}
        submitting={help.submitting}
        onHelperRespond={help.respondAsHelper}
        onManagerRespond={help.respondAsManager}
        onCancel={help.cancelRequest}
      />

      <TaskFilters
        search={search}
        onSearchChange={setSearch}
        statusFilter={statusFilter}
        onStatusChange={setStatusFilter}
        priorityFilter={priorityFilter}
        onPriorityChange={setPriorityFilter}
      />

      <TaskList
        tasks={filteredTasks}
        totalCount={tasks.length}
        isAdmin={isAdmin}
        isManager={isManager}
        isEmployee={isEmployee}
        canAssign={canCreate}
        firstTaskLabel={isEmployee ? "Create Your First Task" : "Assign First Task"}
        canDeactivate={canDeactivate}
        onAssignFirst={openCreateModal}
        onUpdateProgress={openProgressModal}
        onDeactivate={deactivateTask}
        onOpenBreakdown={(task) => setBreakdownTaskId(task._id)}
        onRequestHelp={(task) => {
          setError("");
          setHelpTask(task);
        }}
      />

      {showCreateModal && canCreate && (
        <CreateTaskModal
          selfAssign={isEmployee}
          employees={employees}
          submitting={submitting}
          onClose={() => setShowCreateModal(false)}
          onSubmit={createTask}
        />
      )}

      {progressTask && isEmployee && (
        <UpdateProgressModal
          task={progressTask}
          submitting={submitting}
          onClose={() => setProgressTask(null)}
          onSubmit={updateProgress}
        />
      )}

      {helpTask && isEmployee && (
        <HelpRequestModal
          task={helpTask}
          submitting={help.submitting}
          loadTeamMembers={help.loadTeamMembers}
          onClose={() => setHelpTask(null)}
          onSubmit={async (payload) => {
            const message = await help.createRequest(payload);
            if (!message) setSuccess("Help request sent to your teammate.");
            return message;
          }}
        />
      )}

      {breakdownTask && (
        <TaskBreakdownModal
          task={breakdownTask}
          isEmployee={isEmployee}
          onClose={() => setBreakdownTaskId(null)}
          onUpdated={applyBreakdown}
        />
      )}
    </div>
  );
}
