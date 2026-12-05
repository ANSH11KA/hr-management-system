// Generic table inside a horizontal-scroll wrapper.
// columns: [{ key, header, render?(row), mono?, align?: "left"|"right", className? }]

export default function DataTable({
  columns,
  rows = [],
  rowKey = "_id",
  caption,
  loading = false,
  emptyMessage = "No records yet.",
}) {
  const keyOf = (row, index) =>
    typeof rowKey === "function" ? rowKey(row) : row[rowKey] ?? index;

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-max text-left text-sm">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr>
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                className={`px-4 py-3 font-medium ${column.align === "right" ? "text-right" : ""}`}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {loading || rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="px-4 py-10 text-center text-slate-500">
                {loading ? "Loading…" : emptyMessage}
              </td>
            </tr>
          ) : (
            rows.map((row, index) => (
              <tr key={keyOf(row, index)}>
                {columns.map((column) => (
                  <td
                    key={column.key}
                    className={`px-4 py-3 align-middle text-slate-700 ${column.mono ? "font-mono text-[13px]" : ""} ${
                      column.align === "right" ? "text-right" : ""
                    } ${column.className || ""}`}
                  >
                    {column.render ? column.render(row) : row[column.key] ?? "—"}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
