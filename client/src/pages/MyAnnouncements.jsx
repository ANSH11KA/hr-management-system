import { useEffect, useRef, useState } from "react";
import { useOutletContext, useSearchParams } from "react-router-dom";
import { CheckCheck, Megaphone, RefreshCw, Star } from "lucide-react";

import api, { errMsg } from "../api";
import { formatDateTime } from "../components/policies/policyFiles";

// The viewer's live announcements (important first), read / unread.
// ?announcement=<id> (from the bell) opens that one and marks it read.
export default function MyAnnouncements() {
  const outlet = useOutletContext() || {};
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [open, setOpen] = useState(null);
  const [searchParams] = useSearchParams();
  const focusId = searchParams.get("announcement");
  const focusRef = useRef(null);

  const apply = (data) => setItems(Array.isArray(data?.announcements) ? data.announcements : []);

  const load = async () => {
    try {
      setLoading(true);
      const { data } = await api.get("/announcements/employee", { params: { limit: 200 } });
      apply(data);
      setError("");
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    api
      .get("/announcements/employee", { params: { limit: 200 } })
      .then(({ data }) => apply(data))
      .catch((err) => setError(errMsg(err)))
      .finally(() => setLoading(false));
  }, []);

  const markRead = async (a) => {
    if (a.read) return;
    try {
      await api.post(`/announcements/${a._id}/read`);
      setItems((prev) => prev.map((x) => (x._id === a._id ? { ...x, read: true, readAt: new Date().toISOString() } : x)));
      outlet.refreshAnnouncements?.();
    } catch (err) {
      setError(errMsg(err));
    }
  };

  const toggle = (a) => {
    setOpen(open === a._id ? null : a._id);
    if (open !== a._id) markRead(a);
  };

  // From the bell: open it, scroll to it and mark it read.
  const focused = items.find((a) => a._id === focusId);
  useEffect(() => {
    if (!focused) return;
    focusRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    if (!focused.read) {
      api
        .post(`/announcements/${focused._id}/read`)
        .then(() => setItems((prev) => prev.map((x) => (x._id === focused._id ? { ...x, read: true, readAt: new Date().toISOString() } : x))))
        .catch(() => {});
    }
  }, [focused]);

  const unread = items.filter((a) => !a.read).length;
  const shown = items.filter((a) => !onlyUnread || !a.read);

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-indigo-100 p-3 text-indigo-700">
            <Megaphone size={24} />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Announcements</h1>
            <p className="mt-1 text-sm text-gray-500">{unread ? `${unread} unread` : "You're all caught up."}</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <input type="checkbox" checked={onlyUnread} onChange={(e) => setOnlyUnread(e.target.checked)} /> Only unread
          </label>
          <button onClick={load} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
            <RefreshCw size={16} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        </div>
      </div>

      {error && <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>}

      {loading ? (
        <p className="rounded-xl border bg-white py-16 text-center text-sm text-gray-500">Loading announcements...</p>
      ) : shown.length === 0 ? (
        <p className="rounded-xl border bg-white py-16 text-center text-sm text-gray-500">{onlyUnread ? "No unread announcements." : "No announcements right now."}</p>
      ) : (
        <ul className="space-y-3">
          {shown.map((a) => {
            const expanded = open === a._id || a._id === focusId;
            return (
              <li
                key={a._id}
                ref={a._id === focusId ? focusRef : undefined}
                className={`overflow-hidden rounded-xl border bg-white shadow-sm ${a._id === focusId ? "border-indigo-400 ring-2 ring-indigo-200" : a.important ? "border-amber-300" : "border-gray-200"}`}
              >
                <button onClick={() => toggle(a)} className="flex w-full items-start gap-3 p-4 text-left" aria-expanded={expanded}>
                  <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${a.read ? "bg-transparent" : "bg-indigo-600"}`} aria-label={a.read ? "Read" : "Unread"} />
                  <div className="min-w-0 flex-1">
                    <p className={`flex items-center gap-1.5 ${a.read ? "font-medium text-gray-700" : "font-semibold text-gray-900"}`}>
                      {a.important && <Star size={15} className="shrink-0 fill-amber-400 text-amber-500" aria-label="Important" />}
                      <span className="truncate">{a.title}</span>
                    </p>
                    <p className="mt-0.5 text-xs text-gray-500">
                      {a.type} · {formatDateTime(a.publishAt || a.publishedAt)}
                      {a.expiresAt ? ` · until ${formatDateTime(a.expiresAt)}` : ""}
                    </p>
                    {!expanded && <p className="mt-1 truncate text-sm text-gray-600">{a.description}</p>}
                  </div>
                </button>
                {expanded && (
                  <div className="border-t border-gray-100 px-4 pb-4 pt-3">
                    <p className="whitespace-pre-line text-sm leading-6 text-gray-700">{a.description}</p>
                    {a.read && (
                      <p className="mt-3 flex items-center gap-1 text-xs text-green-700">
                        <CheckCheck size={14} /> Read
                      </p>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
