import { useEffect, useState } from "react";
import { Plus, ShieldCheck, Trash2 } from "lucide-react";

import DataTable from "../../../../../components/form/DataTable";
import InfoBanner from "../../../../../components/form/InfoBanner";
import Alert from "../../../../../components/shared/Alert";
import { errMsg } from "../../../../../api";
import { RULES } from "../../../../../shared/fieldRules.js";
import useSectionBridge from "../../../hooks/useSectionBridge";
import { getPortalSection, savePortalSection, serverFieldErrors } from "../../../services/companyProfileService";
import { PORTALS, PORTAL_STATUSES } from "../../../config/companyOptions";

// 05 Portal credentials (spec §4/05). Login IDs and contact details only:
// there is no password field anywhere. Opening this section is logged.

const newKey = () => crypto.randomUUID();

const toRow = (portal = {}) => ({
  key: portal._id || newKey(),
  _id: portal._id,
  portal: portal.portal || "",
  label: portal.label || "",
  url: portal.url || "",
  loginId: portal.loginId || "",
  registeredEmail: portal.registeredEmail || "",
  // Blank keeps the stored number; the server only sends the masked one.
  registeredMobile: "",
  registeredMobileMasked: portal.registeredMobileMasked || "",
  clearMobile: false,
  lastVerifiedOn: portal.lastVerifiedOn || "",
  status: portal.status || "active",
});

const payload = (row) => ({
  _id: row._id,
  portal: row.portal,
  label: row.label.trim(),
  url: row.url.trim(),
  loginId: row.loginId.trim(),
  registeredEmail: row.registeredEmail.trim(),
  registeredMobile: row.registeredMobile.trim(),
  clearMobile: row.clearMobile,
  lastVerifiedOn: row.lastVerifiedOn,
  status: row.status,
});

const validate = (rows) => {
  const errors = {};
  rows.forEach((row, index) => {
    const key = (field) => `portals.${index}.${field}`;
    if (!row.portal) errors[key("portal")] = "Select the portal.";
    if (row.portal === "other" && !row.label.trim()) errors[key("label")] = "Name the portal.";
    if (row.url.trim() && !/^https?:\/\/\S+$/i.test(row.url.trim())) errors[key("url")] = "Start with https://.";
    if (row.registeredEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.registeredEmail.trim())) {
      errors[key("registeredEmail")] = "Enter a valid email.";
    }
    const mobile = row.registeredMobile.replace(/[\s-]/g, "");
    if (mobile && !/^\+?\d{10,13}$/.test(mobile)) errors[key("registeredMobile")] = "Enter a 10-digit mobile.";
  });
  return errors;
};

const cellInput = "field-control min-w-[150px]";
const ErrorText = ({ children }) =>
  children ? <p className="mt-1 max-w-[220px] whitespace-normal text-xs text-red-700">{children}</p> : null;

export default function PortalSection({ company, setDirty, registerActions }) {
  const [baseline, setBaseline] = useState(null);
  const [rows, setRows] = useState([]);
  const [errors, setErrors] = useState({});
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let ignore = false;
    getPortalSection(company._id)
      .then((data) => {
        if (ignore) return;
        const next = data.portals.map(toRow);
        setBaseline(next);
        setRows(next);
      })
      .catch((error) => !ignore && setLoadError(errMsg(error)));
    return () => {
      ignore = true;
    };
  }, [company._id]);

  const dirty = Boolean(baseline) && JSON.stringify(rows.map(payload)) !== JSON.stringify(baseline.map(payload));

  const update = (index, patch) => {
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));
    setErrors((current) => {
      const next = { ...current };
      for (const field of Object.keys(patch)) delete next[`portals.${index}.${field}`];
      return next;
    });
  };

  const remove = (index) => {
    setRows((current) => current.filter((_, i) => i !== index));
    setErrors({});
  };

  const add = () => setRows((current) => [...current, toRow()]);

  const save = async () => {
    const validation = validate(rows);
    if (Object.keys(validation).length) {
      setErrors(validation);
      throw new Error("Please fix the highlighted fields.");
    }
    try {
      const result = await savePortalSection(company._id, { portals: rows.map(payload) });
      const next = result.portals.map(toRow);
      setBaseline(next);
      setRows(next);
      setErrors({});
      return result.company;
    } catch (error) {
      const fields = serverFieldErrors(error);
      if (fields) setErrors(fields);
      throw error;
    }
  };

  const cancel = () => {
    setRows(baseline || []);
    setErrors({});
  };

  useSectionBridge({ dirty, save, cancel, setDirty, registerActions });

  if (loadError) return <Alert msg={{ type: "error", text: loadError }} />;

  const err = (index, field) => errors[`portals.${index}.${field}`];

  const columns = [
    {
      key: "portal",
      header: "Portal",
      render: (row) => {
        const index = rows.indexOf(row);
        const info = PORTALS.find((item) => item.value === row.portal);
        return (
          <div className="space-y-2">
            <select
              aria-label="Portal"
              className={cellInput}
              value={row.portal}
              onChange={(event) => {
                const next = PORTALS.find((item) => item.value === event.target.value);
                update(index, { portal: event.target.value, url: row.url || next?.url || "" });
              }}
            >
              <option value="">Select…</option>
              {PORTALS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
            <ErrorText>{err(index, "portal")}</ErrorText>
            {(row.portal === "other" || row.portal === "pt") && (
              <>
                <input
                  aria-label={row.portal === "pt" ? "State" : "Portal name"}
                  className={cellInput}
                  placeholder={row.portal === "pt" ? "State" : "Portal name"}
                  value={row.label}
                  maxLength={80}
                  onChange={(event) =>
                    update(index, { label: (row.portal === "pt" ? RULES.place : RULES.orgName).clean(event.target.value) })
                  }
                />
                <ErrorText>{err(index, "label")}</ErrorText>
              </>
            )}
            <input
              aria-label="Portal URL"
              type="url"
              className={`${cellInput} text-xs`}
              placeholder={info?.url || "https://"}
              value={row.url}
              onChange={(event) => update(index, { url: event.target.value })}
            />
            <ErrorText>{err(index, "url")}</ErrorText>
          </div>
        );
      },
    },
    {
      key: "loginId",
      header: "Login ID",
      render: (row) => {
        const index = rows.indexOf(row);
        return (
          <>
            <input
              aria-label="Login ID"
              className={`${cellInput} font-mono`}
              autoComplete="off"
              value={row.loginId}
              maxLength={120}
              onChange={(event) => update(index, { loginId: event.target.value })}
            />
            <ErrorText>{err(index, "loginId")}</ErrorText>
          </>
        );
      },
    },
    {
      key: "registeredEmail",
      header: "Registered email",
      render: (row) => {
        const index = rows.indexOf(row);
        return (
          <>
            <input
              aria-label="Registered email"
              type="email"
              className={cellInput}
              value={row.registeredEmail}
              onChange={(event) => update(index, { registeredEmail: event.target.value })}
            />
            <ErrorText>{err(index, "registeredEmail")}</ErrorText>
          </>
        );
      },
    },
    {
      key: "registeredMobile",
      header: "Mobile",
      render: (row) => {
        const index = rows.indexOf(row);
        const hasStored = Boolean(row.registeredMobileMasked) && !row.clearMobile;
        return (
          <>
            <input
              aria-label="Registered mobile"
              type="tel"
              inputMode="tel"
              className={`${cellInput} font-mono`}
              placeholder={hasStored ? row.registeredMobileMasked : "10-digit mobile"}
              value={row.registeredMobile}
              onChange={(event) => update(index, { registeredMobile: event.target.value })}
            />
            {hasStored && !row.registeredMobile && (
              <button
                type="button"
                className="mt-1 block text-xs text-slate-500 hover:text-red-700"
                onClick={() => update(index, { clearMobile: true })}
              >
                Remove number
              </button>
            )}
            <ErrorText>{err(index, "registeredMobile")}</ErrorText>
          </>
        );
      },
    },
    {
      key: "lastVerifiedOn",
      header: "Last verified",
      render: (row) => {
        const index = rows.indexOf(row);
        return (
          <>
            <input
              aria-label="Last verified on"
              type="date"
              className={cellInput}
              value={row.lastVerifiedOn}
              onChange={(event) => update(index, { lastVerifiedOn: event.target.value })}
            />
            <ErrorText>{err(index, "lastVerifiedOn")}</ErrorText>
          </>
        );
      },
    },
    {
      key: "status",
      header: "Status",
      render: (row) => {
        const index = rows.indexOf(row);
        return (
          <select
            aria-label="Status"
            className={cellInput}
            value={row.status}
            onChange={(event) => update(index, { status: event.target.value })}
          >
            {PORTAL_STATUSES.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        );
      },
    },
    {
      key: "actions",
      header: <span className="sr-only">Remove</span>,
      align: "right",
      render: (row) => (
        <button
          type="button"
          aria-label="Remove portal"
          className="rounded p-2 text-slate-400 hover:bg-red-50 hover:text-red-700"
          onClick={() => remove(rows.indexOf(row))}
        >
          <Trash2 size={16} aria-hidden="true" />
        </button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <InfoBanner title="No passwords here">
        Passwords are <strong>not</strong> stored. OTPs go to the registered mobile. Every time this section is opened, the
        view is recorded in the audit log.
      </InfoBanner>

      <section aria-labelledby="portal-table" className="card space-y-4 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 id="portal-table" className="flex items-center gap-2 cp-heading">
            <ShieldCheck size={18} className="text-indigo-600" aria-hidden="true" />
            Portal logins
          </h3>
          <button type="button" className="btn-secondary h-10" onClick={add}>
            <Plus size={16} aria-hidden="true" /> Add portal
          </button>
        </div>
        <DataTable
          caption="Portal logins"
          columns={columns}
          rows={rows}
          rowKey="key"
          loading={baseline === null}
          emptyMessage="No portal logins yet. Add GST, EPFO, ESIC and the others you use."
        />
      </section>
    </div>
  );
}
