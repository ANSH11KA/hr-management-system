import { useMemo } from "react";
import {
  ClipboardList,
  Clock,
  TrendingUp,
  CheckCircle2,
  CircleAlert,
} from "lucide-react";

import { isOverdue } from "./taskUtils";

function StatCard({ title, value, icon: Icon, color, description }) {
  return (
    <div
      title={description}
      className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5 shadow-sm"
    >
      <div className={`rounded-lg p-2 ${color}`}>
        <Icon size={16} />
      </div>

      <div className="min-w-0">
        <p className="text-xl font-bold leading-none text-slate-800">{value}</p>
        <p className="mt-1 truncate text-xs font-medium text-slate-500">
          {title}
        </p>
      </div>
    </div>
  );
}

export default function TaskStats({ tasks }) {
  const stats = useMemo(
    () => ({
      total: tasks.length,
      pending: tasks.filter((t) => t.status === "Pending").length,
      inProgress: tasks.filter((t) => t.status === "In Progress").length,
      completed: tasks.filter((t) => t.status === "Completed").length,
      overdue: tasks.filter(isOverdue).length,
    }),
    [tasks]
  );

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
      <StatCard
        title="Total Tasks"
        value={stats.total}
        icon={ClipboardList}
        color="bg-blue-100 text-blue-700"
        description="All active assignments"
      />
      <StatCard
        title="Pending"
        value={stats.pending}
        icon={Clock}
        color="bg-amber-100 text-amber-700"
        description="Waiting to start"
      />
      <StatCard
        title="In Progress"
        value={stats.inProgress}
        icon={TrendingUp}
        color="bg-indigo-100 text-indigo-700"
        description="Currently being worked on"
      />
      <StatCard
        title="Completed"
        value={stats.completed}
        icon={CheckCircle2}
        color="bg-emerald-100 text-emerald-700"
        description="Successfully completed"
      />
      <StatCard
        title="Overdue"
        value={stats.overdue}
        icon={CircleAlert}
        color="bg-red-100 text-red-700"
        description="Past their due date"
      />
    </div>
  );
}
