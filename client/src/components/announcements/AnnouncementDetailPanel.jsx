import { useEffect, useState } from "react";
import { Download, RefreshCw, X } from "lucide-react";

import api, { errMsg } from "../../api";
import { blobErrorMessage, downloadFromApi } from "../../utils/download";
import { formatDateTime } from "../policies/policyFiles";

const ACTIONS = { created: "Created", edited: "Edited", published: "Published", archived: "Archived" };

// HR's view of one announcement: who in the audience has and hasn't read
// it (with CSV) and its history. Give it key={announcementId}.
export default function AnnouncementDetailPanel({ announcementId, onClose }) {
  const [announcement, setAnnouncement] = useState(null);
  const [report, setReport] = useState(null);
  const [tab, setTab] = useState("reads");
  const [onlyUnread, setOnlyUnread] = useState(true);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    Promise.all([api.get(`/announcements/${announcementId}`), api.get(`/announcements/${announcementId}/reads`)])
      .then(([one, reads]) => {
        if (!alive) return;
        setAnnouncement(one.data.announcement);
        setReport(reads.data);
        setError("");
      })
      .catch((err) => alive && setError(errMsg(err)));
    return () => {
      alive = false;
    };
  }, [announcementId, reload]);

  const csv = async () => {
    try {
      await downloadFromApi(`/announcements/${announcementId}/reads`, { params: { format: "csv" }, fallbackName: "announcement-reads.csv" });
    } catch (err) {
      setError(await blobErrorMessage(err));
    }
  };

  const rows = (report?.rows || []).filter((r) => !onlyUnread || !r.read);

  return (
    <div className="overflow-hidden rounded-xl border border-indigo-200 bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4">
        <div className="min-w-0">
          <h2 className="truncate text-lg font-semibold text-gray-900">{announcement?.title || "Announcement"}</h2>
          <p className="text-xs text-gray-500">{announcement ? `${announcement.type} · ${announcement.state}` : ""}</p>
        </div>
        <button onClick={onClose} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label="Close">
          <X size={20} />
        </button>
      </div>
      <div className="flex gap-1 border-b border-gray-200 px-5 pt-2 text-sm">
        {[
          ["reads", "Read by"],
          ["history", "History"],
        ].map(([key, label]) => (
          <button key={key} onClick={() => setTab(key)} className={`rounded-t-lg px-3 py-2 font-medium ${tab === key ? "border-b-2 border-indigo-600 text-indigo-700" : "text-gray-600"}`}>
            {label}
          </button>
        ))}
      </div>
      <div className="space-y-4 p-5">
        {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {tab === "reads" && report && (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-sm text-gray-700">
                <b>{report.read}</b> of <b>{report.total}</b> employees in the audience have read it; <b className="text-amber-700">{report.unread}</b> haven't.
              </p>
              <label className="flex items-center gap-2 text-sm text-gray-700">
                <input type="checkbox" checked={onlyUnread} onChange={(e) => setOnlyUnread(e.target.checked)} /> Only unread
              </label>
              <button onClick={() => setReload((n) => n + 1)} className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50">
                <RefreshCw size={14} /> Refresh
              </button>
              <button onClick={csv} className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-indigo-700">
                <Download size={14} /> CSV
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-left text-sm">
                <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                  <tr>
                    <th className="px-3 py-2">Employee</th>
                    <th className="px-3 py-2">Department</th>
                    <th className="px-3 py-2">Read</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={3} className="px-3 py-6 text-center text-gray-500">
                        {onlyUnread ? "Everyone in the audience has read it." : "No employees in the audience."}
                      </td>
                    </tr>
                  )}
                  {rows.map((r) => (
                    <tr key={r.employeeId}>
                      <td className="px-3 py-2">
                        <span className="font-medium text-gray-900">{r.name}</span> <span className="text-xs text-gray-500">{r.employeeCode}</span>
                      </td>
                      <td className="px-3 py-2 text-gray-600">{r.department || "-"}</td>
                      <td className="px-3 py-2">{r.read ? <span className="text-green-700">{formatDateTime(r.readAt)}</span> : <span className="font-medium text-amber-700">Not yet</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        {tab === "history" && (
          <ol className="space-y-2">
            {(announcement?.history || []).length === 0 && <li className="text-sm text-gray-500">No history recorded (created before history was kept).</li>}
            {[...(announcement?.history || [])].reverse().map((h, i) => (
              <li key={i} className="rounded-lg border border-gray-100 bg-gray-50 px-3 py-2 text-sm">
                <p className="text-gray-900">
                  <b>{ACTIONS[h.action] || h.action}</b>
                  {h.fromStatus && h.toStatus && h.fromStatus !== h.toStatus ? ` · ${h.fromStatus} → ${h.toStatus}` : ""}
                </p>
                <p className="text-xs text-gray-500">
                  {h.by?.name || "Someone"} · {formatDateTime(h.at)}
                </p>
                {h.note && <p className="mt-1 text-gray-700">{h.note}</p>}
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
