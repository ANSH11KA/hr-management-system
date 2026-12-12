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
      <table className="w-full min-w-max text-left text-ui">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr>
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                className={`whitespace-nowrap border-b border-line px-[9px] py-[7px] font-semibold ${column.align === "right" ? "text-right" : ""}`}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-divider-row">
          {loading || rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="px-[9px] py-10 text-center text-ink-muted">
                {loading ? "Loading…" : emptyMessage}
              </td>
            </tr>
          ) : (
            rows.map((row, index) => (
              <tr key={keyOf(row, index)}>
                {columns.map((column) => (
                  <td
                    key={column.key}
                    className={`px-[9px] py-[7px] align-middle text-ink ${column.mono ? "font-mono" : ""} ${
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
