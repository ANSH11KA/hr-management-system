import { useEffect, useState } from "react";

import api, { errMsg } from "../../api";
import EmployeeHistory from "./EmployeeHistory";

// A manager: the history of one of their direct or indirect reports
// (GET /employees lists only those for a manager).

const nameOf = (employee) =>
  [employee.personal?.firstName, employee.personal?.lastName].filter(Boolean).join(" ") || employee.user?.name || employee.employeeId;

export default function TeamHistory() {
  const [team, setTeam] = useState(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState("");

  useEffect(() => {
    let ignore = false;
    // The list is paged (50 at most per page).
    const load = async () => {
      const all = [];
      for (let page = 1; ; page += 1) {
        const { data } = await api.get("/employees", { params: { limit: 50, page } });
        all.push(...(data.items || []));
        if (page >= (data.pages || 1)) return all;
      }
    };
    load()
      .then((all) => !ignore && setTeam(all))
      .catch((err) => !ignore && setError(errMsg(err)));
    return () => {
      ignore = true;
    };
  }, []);

  if (error) return <p className="text-sm text-red-600">{error}</p>;
  if (team === null) return <p className="text-sm text-slate-500">Loading your team…</p>;
  if (!team.length) return <p className="text-sm text-slate-500">Nobody reports to you.</p>;

  return (
    <div className="space-y-4">
      <label className="block text-xs font-semibold text-slate-600">
        Team member
        <select className="field-control mt-1 h-10 w-full max-w-sm" value={selected} onChange={(event) => setSelected(event.target.value)}>
          <option value="">Choose someone</option>
          {team.map((employee) => (
            <option key={employee._id} value={employee._id}>
              {nameOf(employee)} ({employee.employeeId})
            </option>
          ))}
        </select>
      </label>
      {selected && <EmployeeHistory key={selected} employeeId={selected} showTransfersLink={false} />}
    </div>
  );
}
