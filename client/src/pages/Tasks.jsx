import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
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
import TaskDetailDrawer from "../components/tasks/TaskDetailDrawer";
import HelpRequestsPanel from "../components/tasks/help/HelpRequestsPanel";
import HelpRequestModal from "../components/tasks/help/HelpRequestModal";
import { getEmployeeName } from "../components/tasks/taskUtils";
import { workEntriesApi } from "../components/workBreakdown/workBreakdownUtils";
import { EMPTY_FILTERS, canWorkOn, taskPermissions } from "../components/tasks/taskAccess";

export default function Tasks() {
  const { user } = useAuth();
  const perms = useMemo(() => taskPermissions(user), [user]);
  const [searchParams, setSearchParams] = useSearchParams();

  // ---------- filters (server side), search (on the page) ----------

  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [search, setSearch] = useState("");

  const {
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
  } = useTaskAssignments(perms.canAssignOthers, filters);

  // requester asks -> helper accepts -> a reviewer approves where needed
  // -> the helper reports progress
  const canReadHelp = (user?.permissions || []).some((code) => code === "help_request.read" || code === "help_request.org.read");
  const help = useHelpRequests(() => fetchTasks(false), canReadHelp);

  const shownTasks = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return tasks;
    return tasks.filter(
      (task) =>
        task.title?.toLowerCase().includes(query) ||
        task.description?.toLowerCase().includes(query) ||
        getEmployeeName(task.assignedTo).toLowerCase().includes(query)
    );
  }, [tasks, search]);

  // ---------- modals ----------

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [progressTask, setProgressTask] = useState(null);
  const [helpTask, setHelpTask] = useState(null);

  // ?task=<id> (from a notification) opens the task.
  const detailTaskId = searchParams.get("task");
  const openDetails = (task) => setSearchParams({ task: task._id });
  const closeDetails = () => setSearchParams({});

  // Work breakdown counts and time per shown task (docs/WORK_BREAKDOWN.md).
  const [breakdownSummaries, setBreakdownSummaries] = useState({});
  const shownIds = shownTasks.map((task) => task._id).join(",");
  const [summaryReload, setSummaryReload] = useState(0);
  useEffect(() => {
    const ids = shownIds ? shownIds.split(",") : [];
    const chunks = [];
    for (let i = 0; i < ids.length; i += 200) chunks.push(ids.slice(i, i + 200));
    let alive = true;
    Promise.all(chunks.map((chunk) => workEntriesApi.taskSummary(chunk)))
      .then((parts) => alive && setBreakdownSummaries(Object.assign({}, ...parts)))
      .catch(() => {
        // Counts are extra; the tree shows its own errors.
      });
    return () => {
      alive = false;
    };
  }, [shownIds, summaryReload]);
  const helpRequestsOf = (task) => (help.requests || []).filter((request) => String(request.task?._id || request.task) === String(task._id));

  const openCreateModal = () => {
    setError("");
    setShowCreateModal(true);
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

  const selfOnly = !perms.canAssignOthers;

  return (
    <div className="space-y-4 pb-8">
      <TaskHeader
        scope={perms.scope}
        canCreate={perms.canCreate}
        createLabel={selfOnly ? "New Task" : "Assign Task"}
        refreshing={refreshing}
        onRefresh={() => fetchTasks(false)}
        onAssign={openCreateModal}
      />

      <TaskAlerts error={error} success={success} onClearError={() => setError("")} onClearSuccess={() => setSuccess("")} />

      <TaskStats tasks={tasks} />

      <HelpRequestsPanel
        requests={help.requests}
        submitting={help.submitting}
        onHelperRespond={help.respondAsHelper}
        onManagerRespond={help.respondAsManager}
        onProgress={help.updateProgress}
        onCancel={help.cancelRequest}
        onRevoke={help.revokeRequest}
        highlightId={searchParams.get("help")}
      />

      <TaskFilters
        search={search}
        onSearchChange={setSearch}
        filters={filters}
        onFiltersChange={setFilters}
        employees={employees}
        showEmployeeFilter={perms.scope !== "own"}
      />

      <TaskList
        tasks={shownTasks}
        totalCount={total}
        perms={perms}
        canAssign={perms.canCreate}
        firstTaskLabel={selfOnly ? "Create Your First Task" : "Assign First Task"}
        onAssignFirst={openCreateModal}
        onOpenDetails={openDetails}
        onUpdateProgress={(task) => {
          setError("");
          setProgressTask(task);
        }}
        onDeactivate={deactivateTask}
        breakdownSummaries={breakdownSummaries}
        helpRequestsOf={helpRequestsOf}
        loadPeople={perms.canHelpRequest ? help.loadTeamMembers : undefined}
        onBreakdownChanged={() => setSummaryReload((n) => n + 1)}
        onRequestHelp={(task) => {
          setError("");
          setHelpTask(task);
        }}
      />

      {showCreateModal && perms.canCreate && (
        <CreateTaskModal
          selfAssign={selfOnly}
          canSelfAssign={perms.hasProfile}
          employees={employees}
          submitting={submitting}
          onClose={() => setShowCreateModal(false)}
          onSubmit={createTask}
        />
      )}

      {progressTask && canWorkOn(progressTask, perms) && (
        <UpdateProgressModal task={progressTask} submitting={submitting} onClose={() => setProgressTask(null)} onSubmit={updateProgress} />
      )}

      {helpTask && perms.canHelpRequest && (
        <HelpRequestModal
          task={helpTask}
          submitting={help.submitting}
          loadTeamMembers={help.loadTeamMembers}
          onClose={() => setHelpTask(null)}
          onSubmit={async (payload) => {
            const message = await help.createRequest(payload);
            if (!message) setSuccess("Help request sent.");
            return message;
          }}
        />
      )}

      {detailTaskId && (
        <TaskDetailDrawer
          key={detailTaskId}
          taskId={detailTaskId}
          perms={perms}
          employees={employees}
          onClose={closeDetails}
          onChanged={() => fetchTasks(false)}
        />
      )}
    </div>
  );
}
