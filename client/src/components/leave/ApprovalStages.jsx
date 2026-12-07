import { CheckCircle2, CircleDashed, CircleSlash, Clock, XCircle } from "lucide-react";

// The approval levels of a leave request made while an approval chain was
// configured (LeaveRequest.approvalStages); nothing for one-step requests.

const STYLES = {
  Approved: { icon: CheckCircle2, className: "text-emerald-600", text: "Approved" },
  Rejected: { icon: XCircle, className: "text-rose-600", text: "Rejected" },
  Skipped: { icon: CircleSlash, className: "text-slate-400", text: "Skipped (none assigned)" },
  Pending: { icon: CircleDashed, className: "text-slate-400", text: "Not yet" },
};

const fmt = (value) =>
  value ? new Date(value).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "";

export default function ApprovalStages({ row }) {
  const stages = row?.approvalStages || [];
  if (!stages.length) return null;
  const current = row.status === "Pending" ? stages.findIndex((stage) => stage.status === "Pending") : -1;

  return (
    <div className="rounded-xl border border-slate-200 p-4">
      <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Approval levels</p>
      <ol className="mt-2 space-y-2">
        {stages.map((stage, index) => {
          const waiting = index === current;
          const style = waiting ? { icon: Clock, className: "text-amber-600", text: "Waiting for a decision" } : STYLES[stage.status] || STYLES.Pending;
          const Icon = style.icon;
          return (
            <li key={index} className="flex items-start gap-2 text-sm">
              <Icon size={16} className={`mt-0.5 shrink-0 ${style.className}`} aria-hidden="true" />
              <div>
                <span className={`font-semibold ${waiting ? "text-slate-900" : "text-slate-700"}`}>
                  {index + 1}. {stage.label}
                </span>
                <span className="text-slate-500">
                  {" "}
                  · {style.text}
                  {stage.decidedAt ? ` ${fmt(stage.decidedAt)}` : ""}
                  {stage.viaFallback ? " (by HR in place of the approver)" : ""}
                </span>
                {stage.note && <p className="text-xs text-slate-500">“{stage.note}”</p>}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
