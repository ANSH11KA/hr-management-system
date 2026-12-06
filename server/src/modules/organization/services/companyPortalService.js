import CompanyPortal from "../models/CompanyPortal.js";
import { PORTAL_STATUSES, PORTAL_TYPES } from "../utils/companyProfileConstants.js";
import { maskTail } from "../../../shared/utils/secretField.js";
import { isValidDateStr, todayStr } from "../../../shared/utils/time.js";
import { childAuditEntries, findCompanyOr404, syncChildren } from "./companyProfileService.js";
import { checkAs } from "../../../shared/validation/fieldRules.js";
import { writeAudit } from "./companyAuditService.js";

// Portal credentials (spec §4/05). Login IDs only: passwords and OTPs are
// never accepted or stored. Every view of the section is audit-logged.

const fieldErrors = (fields) => {
  const messages = Object.values(fields);
  return Object.assign(
    new Error(messages.length === 1 ? messages[0] : `Please fix ${messages.length} fields before saving.`),
    { statusCode: 400, fields }
  );
};

const text = (value) => (typeof value === "string" ? value.trim() : "");

const PORTAL_LABELS = {
  gst: "GST",
  epfo: "EPFO",
  esic: "ESIC",
  income_tax: "Income Tax",
  mca: "MCA V3",
  pt: "Professional Tax",
  udyam: "Udyam",
  shram_suvidha: "Shram Suvidha",
  other: "Other",
};

// Keys that look like a secret anywhere in a portal row are refused.
const SECRET_KEY = /pass|pwd|otp|secret|token|pin$/i;

export const findSecretKeys = (row) =>
  Object.keys(row || {}).filter((key) => SECRET_KEY.test(key));

const portalName = (portal) =>
  portal.portal === "other" ? portal.label || "Other" : `${PORTAL_LABELS[portal.portal] || portal.portal}${portal.label ? ` (${portal.label})` : ""}`;

const publicPortal = (portal) => ({
  _id: portal._id,
  portal: portal.portal,
  label: portal.label,
  url: portal.url,
  loginId: portal.loginId,
  registeredEmail: portal.registeredEmail,
  registeredMobileMasked: maskTail(portal.registeredMobile),
  hasMobile: Boolean(portal.registeredMobile),
  lastVerifiedOn: portal.lastVerifiedOn,
  status: portal.status,
  updatedAt: portal.updatedAt,
});

const listPortals = async (companyId) => {
  const portals = await CompanyPortal.find({ company: companyId }).sort({ portal: 1, createdAt: 1 }).lean();
  return portals.map(publicPortal);
};

export const getPortalSection = async (companyId, userId) => {
  const company = await findCompanyOr404(companyId);
  const portals = await listPortals(company._id);

  await writeAudit(company._id, userId, [
    {
      entity: "portal_section",
      entityId: null,
      entityLabel: "Portal credentials",
      action: "view",
      field: "",
      oldValue: "",
      newValue: `${portals.length} portal${portals.length === 1 ? "" : "s"}`,
    },
  ]);

  return { portals };
};

export const savePortalSection = async (companyId, body = {}, userId) => {
  const company = await findCompanyOr404(companyId);
  const input = Array.isArray(body.portals) ? body.portals.slice(0, 50) : [];
  const existing = new Map(
    (await CompanyPortal.find({ company: company._id }).lean()).map((portal) => [String(portal._id), portal])
  );
  const errors = {};

  const rows = input.map((raw = {}, index) => {
    const path = (field) => `portals.${index}.${field}`;

    const secretKeys = findSecretKeys(raw);
    if (secretKeys.length) {
      errors[path("loginId")] = "Passwords, OTPs and other secrets are never stored here. Remove them.";
    }

    const portal = raw.portal;
    if (!PORTAL_TYPES.includes(portal)) errors[path("portal")] = "Select the portal.";

    const label = text(raw.label);
    if (label.length > 80) errors[path("label")] = "Must not exceed 80 characters.";
    else if (checkAs("orgName", label, "Portal name")) errors[path("label")] = checkAs("orgName", label, "Portal name");
    if (portal === "other" && !label) errors[path("label")] = "Name the portal.";

    const url = text(raw.url);
    if (url) {
      try {
        const parsed = new URL(url);
        if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("protocol");
      } catch {
        errors[path("url")] = "Enter a full web address starting with https://.";
      }
    }
    if (url.length > 300) errors[path("url")] = "Must not exceed 300 characters.";

    const loginId = text(raw.loginId);
    if (loginId.length > 120) errors[path("loginId")] = "Must not exceed 120 characters.";

    const registeredEmail = text(raw.registeredEmail).toLowerCase();
    if (registeredEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(registeredEmail)) {
      errors[path("registeredEmail")] = "Enter a valid email address.";
    }

    // The client only ever sees the masked mobile: blank means "keep it".
    let registeredMobile = String(raw.registeredMobile ?? "").replace(/[\s-]/g, "");
    const previous = raw._id ? existing.get(String(raw._id)) : null;
    if (!registeredMobile && previous && !raw.clearMobile) registeredMobile = previous.registeredMobile;
    else if (registeredMobile && !/^\+?\d{10,13}$/.test(registeredMobile)) {
      errors[path("registeredMobile")] = "Enter a 10-digit mobile number (country code optional).";
    }

    const lastVerifiedOn = text(raw.lastVerifiedOn);
    if (lastVerifiedOn && (!isValidDateStr(lastVerifiedOn) || lastVerifiedOn > todayStr())) {
      errors[path("lastVerifiedOn")] = "Enter a valid date that is not in the future.";
    }

    const status = raw.status || "active";
    if (!PORTAL_STATUSES.includes(status)) errors[path("status")] = "Select a valid status.";

    return {
      _id: raw._id || undefined,
      portal,
      label,
      url,
      loginId,
      registeredEmail,
      registeredMobile,
      lastVerifiedOn,
      status,
    };
  });

  if (Object.keys(errors).length) throw fieldErrors(errors);

  const changes = await syncChildren(CompanyPortal, company._id, rows, userId);

  await writeAudit(
    company._id,
    userId,
    childAuditEntries(
      "portal",
      changes,
      {
        portal: (p) => p.portal,
        label: (p) => p.label,
        url: (p) => p.url,
        loginId: (p) => p.loginId,
        registeredEmail: (p) => p.registeredEmail,
        registeredMobile: (p) => maskTail(p.registeredMobile),
        lastVerifiedOn: (p) => p.lastVerifiedOn,
        status: (p) => p.status,
      },
      portalName
    )
  );

  return { portals: await listPortals(company._id) };
};
