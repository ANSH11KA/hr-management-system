import { useMemo } from "react";
import {
  ClipboardList,
  Clock,
  TrendingUp,
  CheckCircle2,
  CircleAlert,
} from "lucide-react";

import { isOverdue } from "./taskUtils";
import { NumberCards, NumberCard } from "../shared/NumberCards";

// Number card (shared component); the description shows in its detail box.
function StatCard({ title, value, icon, description }) {
  return <NumberCard label={title} value={value} detail={description} icon={icon} />;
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
    <NumberCards label="Task summary">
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
    </NumberCards>
  );
}
