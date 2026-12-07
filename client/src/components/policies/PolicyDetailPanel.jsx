import { useEffect, useState } from "react";
import { Download, Eye, RefreshCw, X } from "lucide-react";

import api, { errMsg } from "../../api";
import { downloadFromApi, blobErrorMessage } from "../../utils/download";
import { formatDate, formatDateTime, openPolicyDocument } from "./policyFiles";

const ACTIONS = { created: "Created", edited: "Edited", published: "Published", new_version: "New version", archived: "Archived" };

// HR's view of one policy: who has / hasn't acknowledged each version
// (with CSV), the published versions and the history. Give it key={policyId}
// so a different policy starts afresh.
export default function PolicyDetailPanel({ policyId, onClose }) {
  const [policy, setPolicy] = useState(null);
  const [tab, setTab] = useState("acks");
  const [version, setVersion] = useState("");
  const [report, setReport] = useState(null);
  const [onlyPending, setOnlyPending] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    api
      .get(`/policies/${policyId}`)
      .then(({ data }) => {
        if (!alive) return;
        setPolicy(data.policy);
        setVersion(data.policy?.version ? String(data.policy.version) : "");
        if (!data.policy?.version) setTab("history");
      })
      .catch((err) => alive && setError(errMsg(err)))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [policyId]);

  // reload: bumped by the Refresh button.
  const [reload, setReload] = useState(0);
  const loadReport = () => setReload((n) => n + 1);

  useEffect(() => {
    if (tab !== "acks" || !version) return undefined;
    let alive = true;
    api
      .get(`/policies/${policyId}/acknowledgements`, { params: { version } })
      .then(({ data }) => {
        if (!alive) return;
        setReport(data);
        setError("");
      })
      .catch((err) => alive && setError(errMsg(err)));
    return () => {
      alive = false;
    };
  }, [tab, policyId, version, reload]);

  const downloadCsv = async () => {
    try {
      await downloadFromApi(`/policies/${policyId}/acknowledgements`, { params: { version, format: "csv" }, fallbackName: `policy-acknowledgements-v${version}.csv` });
    } catch (err) {
      setError(await blobErrorMessage(err));
    }
  };

  const openVersion = async (v, download) => {
    try {
      await openPolicyDocument(policy, { version: v, download });
    } catch (err) {
      setError(err.message);
    }
  };

  const rows = (report?.rows || []).filter((r) => !onlyPending || !r.acknowledged);
  const versions = [...(policy?.versions || [])].reverse();

  return (
    <div className="overflow-hidden rounded-xl border border-indigo-200 bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4">
        <div className="min-w-0">
          <h2 className="truncate text-lg font-semibold text-gray-900">{policy?.title || "Policy"}</h2>
          <p className="text-xs text-gray-500">
            {policy ? `${policy.status}${policy.version ? ` · version ${policy.version}` : ""}` : ""}
          </p>
        </div>
        <button onClick={onClose} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label="Close">
          <X size={20} />
        </button>
      </div>

      <div className="flex gap-1 border-b border-gray-200 px-5 pt-2 text-sm">
        {[
          ["acks", "Acknowledgements", Boolean(policy?.version)],
          ["versions", "Versions", Boolean(policy?.version)],
          ["history", "History", true],
        ].map(([key, label, enabled]) => (
          <button
            key={key}
            disabled={!enabled}
            onClick={() => setTab(key)}
            className={`rounded-t-lg px-3 py-2 font-medium disabled:opacity-40 ${tab === key ? "border-b-2 border-indigo-600 text-indigo-700" : "text-gray-600 hover:text-gray-900"}`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="space-y-4 p-5">
        {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {loading && <p className="text-sm text-gray-500">Loading...</p>}

        {!loading && tab === "acks" && policy?.version > 0 && (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <label className="text-sm text-gray-700">
                Version{" "}
                <select value={version} onChange={(e) => setVersion(e.target.value)} className="ml-1 rounded-lg border border-gray-300 px-2 py-1.5 text-sm">
                  {Array.from({ length: policy.version }, (_, i) => policy.version - i).map((v) => (
                    <option key={v} value={v}>
                      {v}
                      {v === policy.version ? " (current)" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-2 text-sm text-gray-700">
                <input type="checkbox" checked={onlyPending} onChange={(e) => setOnlyPending(e.target.checked)} />
                Only those who haven't acknowledged
              </label>
              <button onClick={loadReport} className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50">
                <RefreshCw size={14} /> Refresh
              </button>
              <button onClick={downloadCsv} className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-indigo-700">
                <Download size={14} /> CSV
              </button>
            </div>

            {report && (
              <p className="text-sm text-gray-700">
                <b>{report.acknowledged}</b> of <b>{report.total}</b> employees in the audience have acknowledged version {report.version};{" "}
                <b className="text-amber-700">{report.pending}</b> haven't.
              </p>
            )}

            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                  <tr>
                    <th className="px-3 py-2">Employee</th>
                    <th className="px-3 py-2">Department</th>
                    <th className="px-3 py-2">Acknowledged</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={3} className="px-3 py-6 text-center text-gray-500">
                        {onlyPending ? "Everyone in the audience has acknowledged this version." : "No employees in the audience."}
                      </td>
                    </tr>
                  )}
                  {rows.map((r) => (
                    <tr key={r.employeeId}>
                      <td className="px-3 py-2">
                        <span className="font-medium text-gray-900">{r.name}</span> <span className="text-xs text-gray-500">{r.employeeCode}</span>
                      </td>
                      <td className="px-3 py-2 text-gray-600">{r.department || "-"}</td>
                      <td className="px-3 py-2">
                        {r.acknowledged ? <span className="text-green-700">{formatDateTime(r.acknowledgedAt)}</span> : <span className="font-medium text-amber-700">Not yet</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {!loading && tab === "versions" && (
          <ul className="divide-y divide-gray-100">
            {versions.length === 0 && policy?.version > 0 && (
              <li className="py-3 text-sm text-gray-500">Version 1 was published before versions were recorded; it is the current text.</li>
            )}
            {versions.map((v) => (
              <li key={v.version} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="font-medium text-gray-900">
                    Version {v.version}
                    {v.version === policy.version && <span className="ml-2 rounded-full bg-green-100 px-2 py-0.5 text-xs text-green-700">current</span>}
                  </p>
                  <p className="text-xs text-gray-500">
                    Published {formatDateTime(v.publishedAt)} · effective {formatDate(v.effectiveDate)}
                  </p>
                  {v.changeNote && <p className="mt-1 text-sm text-gray-700">{v.changeNote}</p>}
                </div>
                {v.attachment?.filePath && (
                  <div className="flex gap-1">
                    <button onClick={() => openVersion(v.version, false)} title="View PDF" className="rounded-lg p-2 text-gray-500 hover:bg-indigo-50 hover:text-indigo-700">
                      <Eye size={16} />
                    </button>
                    <button onClick={() => openVersion(v.version, true)} title="Download PDF" className="rounded-lg p-2 text-gray-500 hover:bg-green-50 hover:text-green-700">
                      <Download size={16} />
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        {!loading && tab === "history" && (
          <ol className="space-y-2">
            {(policy?.history || []).length === 0 && <li className="text-sm text-gray-500">No history recorded (created before history was kept).</li>}
            {[...(policy?.history || [])].reverse().map((h, i) => (
              <li key={i} className="rounded-lg border border-gray-100 bg-gray-50 px-3 py-2 text-sm">
                <p className="text-gray-900">
                  <b>{ACTIONS[h.action] || h.action}</b>
                  {h.version ? ` · version ${h.version}` : ""}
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
