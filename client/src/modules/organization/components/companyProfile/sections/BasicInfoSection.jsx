import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Circle } from "lucide-react";

import FormField, { FieldGrid } from "../../../../../components/form/FormField";
import InfoBanner from "../../../../../components/form/InfoBanner";
import { IMAGE_ACCEPT, IMAGE_MIME_TYPES, formatBytes } from "../../../../../components/form/uploadLimits";
import useOcr from "../../../../../hooks/useOcr";
import CompanyLogo from "../CompanyLogo";
import DocumentButton from "./DocumentButton";
import OcrPanel from "./OcrPanel";
import { OcrAdvice } from "../../../../../components/form/OcrStatus";
import useSectionBridge from "../../../hooks/useSectionBridge";
import useCompanyDocumentUrl from "../../../hooks/useCompanyDocumentUrl";
import {
  COMPANY_STATUSES,
  ENTITY_PROOF,
  ENTITY_TYPES,
  entityProof,
  labelOf,
  proofCategoryFor,
  proofCategoryMatches,
  registrationExample,
  registrationLabel,
} from "../../../config/companyOptions";
import { companySectionPath, findSection } from "../../../config/companySections";
import { validatePan, validateProofNumber, validateTan } from "../../../utils/companyValidators.js";
import { cinYear, entityTypeFromCin, extractCompanyFields } from "../../../utils/companyOcrExtract.js";
import { isoToText } from "../../../../../components/form/dateText.js";
import { FILLED_RING, setPendingProofValues } from "../../../utils/pendingProofValues.js";
import {
  listCompanyDocuments,
  saveBasicSection,
  serverFieldErrors,
  uploadCompanyDocument,
} from "../../../services/companyProfileService";

const MIN_LOGO_PX = 256;

// Where each OCR review field goes on Apply.
const BASIC_OCR_FIELDS = ["entityType", "registrationNumber", "name"];
const LEGAL_OCR_FIELDS = ["legalName", "incorporationDate", "registeredAddress"];
const TAX_OCR_FIELDS = ["pan", "tan"];

const todayIst = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date()
  );

const fromCompany = (company) => ({
  values: {
    name: company.name || "",
    entityType: company.entityType || "",
    registrationNumber: company.registrationNumber || "",
    registrationProofOption: company.registrationProofOption || "",
    companyStatus: company.companyStatus || "active",
  },
  proof: company.registrationProofDocument || null,
  logo: company.logoDocument || null,
});

const formatDate = (value) =>
  value ? new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(new Date(value)) : "";

// Shape a stored document for FileDrop.
const storedFile = (document) =>
  document && {
    name: document.file?.originalName || "Uploaded file",
    meta: [formatBytes(document.file?.size), document.createdAt && `Uploaded ${formatDate(document.createdAt)}`]
      .filter(Boolean)
      .join(" · "),
  };

// rule: entityProof(entityType, option). Like the server, a missing
// required proof or number doesn't block the save (the section then shows
// "needs attention"); invalid values and a proof of the wrong kind do.
const validate = (values, rule, { proofDoc, proofFile }) => {
  const errors = {};
  if (!values.name.trim()) errors.name = "Enter the display name.";
  if (!values.entityType) errors.entityType = "Select the type of entity.";
  if (!rule) return errors;

  if (rule.options && !rule.option && (proofFile || values.registrationNumber.trim())) {
    errors.registrationProofOption = "Choose which document you're uploading.";
  }
  const registration = validateProofNumber(values.registrationNumber, rule.number);
  if (!registration.ok && rule.number) errors.registrationNumber = registration.error;
  if (!proofFile && proofDoc && !proofCategoryMatches(proofDoc.category, rule)) {
    errors.registrationProofDocument = `The file on record isn't a ${rule.proof.title}. Upload the ${rule.proof.title}.`;
  }
  return errors;
};

const imageSize = (file) =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      resolve({ width: image.naturalWidth, height: image.naturalHeight });
      URL.revokeObjectURL(url);
    };
    image.onerror = () => {
      reject(new Error("unreadable"));
      URL.revokeObjectURL(url);
    };
    image.src = url;
  });

export default function BasicInfoSection({ company, setDirty, registerActions }) {
  const [baseline, setBaseline] = useState(() => fromCompany(company));
  const [values, setValues] = useState(baseline.values);
  const [proofDoc, setProofDoc] = useState(baseline.proof);
  const [proofFile, setProofFile] = useState(null);
  const [logoDoc, setLogoDoc] = useState(baseline.logo);
  const [logoFile, setLogoFile] = useState(null);
  const [logoPreview, setLogoPreview] = useState(null);
  const [errors, setErrors] = useState({});
  const [ocrRows, setOcrRows] = useState(null);
  const [notice, setNotice] = useState("");
  // Fields just filled from OCR: highlighted briefly after Apply.
  const [filled, setFilled] = useState(null);
  // Titles of other sections that received pending values on Apply.
  const [forwarded, setForwarded] = useState([]);
  const detailsRef = useRef(null);
  const ocr = useOcr();

  // After Apply: scroll to Step 2 once the review table has gone, then
  // clear the highlight.
  useEffect(() => {
    if (!filled) return undefined;
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    detailsRef.current?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    const timer = setTimeout(() => setFilled(null), 2000);
    return () => clearTimeout(timer);
  }, [filled]);

  const highlight = (name) => `rounded-lg transition-shadow duration-500 ${filled?.includes(name) ? FILLED_RING : ""}`;

  const storedLogoUrl = useCompanyDocumentUrl(company._id, logoDoc?._id);

  const dirty =
    JSON.stringify(values) !== JSON.stringify(baseline.values) ||
    Boolean(proofFile) ||
    Boolean(logoFile) ||
    proofDoc?._id !== baseline.proof?._id ||
    logoDoc?._id !== baseline.logo?._id;

  const setField = (name, value) => {
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
  };

  // Proof and number rules for the current entity type (ENTITY_PROOF).
  const rule = entityProof(values.entityType, values.registrationProofOption);

  // Supporting documents already in 08 Documents, by category.
  const [onFile, setOnFile] = useState(null);
  useEffect(() => {
    let ignore = false;
    listCompanyDocuments(company._id)
      .then((items) => !ignore && setOnFile(new Set(items.map((item) => item.category))))
      .catch(() => !ignore && setOnFile(new Set()));
    return () => {
      ignore = true;
    };
  }, [company._id]);

  // -- Registration proof + OCR ---------------------------------------
  const buildOcrRows = (text, current) => {
    const found = extractCompanyFields(text);
    const rows = [];

    // An LLPIN wins only for LLPs or when there is no CIN at all.
    const useLlpin = Boolean(found.llpin) && (current.entityType === "llp" || !found.cin);
    const number = useLlpin ? found.llpin : found.cin;
    const suggestedType = useLlpin ? "llp" : entityTypeFromCin(found.cin);
    // Check values against the type the document points to, if any.
    const entityType = suggestedType || current.entityType;

    if (suggestedType) {
      rows.push({
        field: "entityType",
        label: "Type of entity",
        extracted: suggestedType,
        extractedLabel: labelOf(ENTITY_TYPES, suggestedType),
        current: current.entityType,
        currentLabel: labelOf(ENTITY_TYPES, current.entityType),
      });
    }

    // Only CIN / LLPIN are read from the text; offer one only where the
    // entity type takes that kind of number (or the type isn't set yet).
    const docRule = entityProof(entityType, current.registrationProofOption);
    if (number && (!docRule || ["cin", "llpin"].includes(docRule.number?.format))) {
      const check = docRule ? validateProofNumber(number, docRule.number) : { ok: true };
      rows.push({
        field: "registrationNumber",
        label: registrationLabel(entityType, current.registrationProofOption),
        extracted: number,
        current: current.registrationNumber,
        error: check.ok ? null : check.error,
        repaired: useLlpin ? found.repaired.llpin : found.repaired.cin,
      });
    }

    if (found.legalName) {
      rows.push({
        field: "name",
        label: "Display name",
        extracted: found.legalName,
        current: current.name,
        error: found.legalName.length > 180 ? "Longer than 180 characters." : null,
      });
    }

    // -- Values for other sections (kept as pending suggestions) --
    const legal = findSection("legal").title;
    const tax = findSection("tax").title;

    if (found.legalName) {
      rows.push({
        field: "legalName",
        label: "Legal name",
        destination: legal,
        extracted: found.legalName,
        current: company.legalName || "",
        error: found.legalName.length > 200 ? "Longer than 200 characters." : null,
      });
    }

    if (found.incorporationDate) {
      const year = cinYear(useLlpin ? "" : found.cin);
      const dateYear = Number(found.incorporationDate.slice(0, 4));
      rows.push({
        field: "incorporationDate",
        label: "Date of incorporation",
        destination: legal,
        extracted: found.incorporationDate,
        extractedLabel: isoToText(found.incorporationDate),
        current: company.incorporationDate || "",
        currentLabel: isoToText(company.incorporationDate || ""),
        error: found.incorporationDate > todayIst() ? "This date is in the future." : null,
        warning:
          year && year !== dateYear
            ? `The CIN gives ${year} as the year of incorporation, but this date is in ${dateYear}. Check which is right.`
            : null,
      });
    } else {
      rows.push({ field: "incorporationDate", label: "Date of incorporation", destination: legal, absent: found.missing.incorporationDate });
    }

    if (!found.registeredAddress) {
      rows.push({ field: "registeredAddress", label: "Registered office address", destination: legal, absent: found.missing.registeredAddress });
    } else {
      rows.push({
        field: "registeredAddress",
        label: "Registered office address",
        destination: legal,
        extracted: found.registeredAddress,
        current: undefined, // addresses aren't loaded here
      });
    }

    if (found.pan) {
      const check = validatePan(found.pan, entityType);
      rows.push({
        field: "pan",
        label: "PAN",
        destination: tax,
        extracted: found.pan,
        current: company.pan || "",
        error: check.ok ? null : check.error,
        repaired: found.repaired.pan,
      });
    }

    if (found.tan) {
      const check = validateTan(found.tan);
      rows.push({
        field: "tan",
        label: "TAN (adds a row)",
        destination: tax,
        extracted: found.tan,
        current: undefined, // TANs aren't loaded here
        error: check.ok ? null : check.error,
        repaired: found.repaired.tan,
      });
    }

    return rows;
  };

  const chooseProof = async (file) => {
    setProofFile(file);
    setErrors((current) => ({ ...current, registrationProofDocument: undefined }));
    setOcrRows(null);
    setForwarded([]);
    const snapshot = values;
    const text = await ocr.run(file);
    if (text !== null) setOcrRows(buildOcrRows(text, snapshot));
  };

  const applyOcr = (picked) => {
    const pick = (fields) =>
      Object.fromEntries(Object.entries(picked).filter(([field]) => fields.includes(field)));
    const basic = pick(BASIC_OCR_FIELDS);
    const legal = pick(LEGAL_OCR_FIELDS);
    const tax = pick(TAX_OCR_FIELDS);

    setValues((current) => ({ ...current, ...basic }));
    setErrors((current) => {
      const next = { ...current };
      for (const field of Object.keys(basic)) delete next[field];
      // A new entity type changes how the number is checked.
      if (basic.entityType) delete next.registrationNumber;
      return next;
    });
    setPendingProofValues(company._id, "legal", legal);
    setPendingProofValues(company._id, "tax", tax);
    setForwarded([
      Object.keys(legal).length && findSection("legal").title,
      Object.keys(tax).length && findSection("tax").title,
    ].filter(Boolean));

    setOcrRows(null);
    ocr.reset();
    if (Object.keys(basic).length) setFilled(Object.keys(basic));
  };

  // -- Logo --------------------------------------------------------------
  const chooseLogo = async (file) => {
    try {
      const { width, height } = await imageSize(file);
      if (width < MIN_LOGO_PX || height < MIN_LOGO_PX) {
        setErrors((current) => ({
          ...current,
          logoDocument: `The logo must be at least ${MIN_LOGO_PX} × ${MIN_LOGO_PX} pixels. This one is ${width} × ${height}.`,
        }));
        return;
      }
    } catch {
      setErrors((current) => ({ ...current, logoDocument: "This image couldn't be opened. Try another file." }));
      return;
    }

    if (logoPreview) URL.revokeObjectURL(logoPreview);
    setLogoPreview(URL.createObjectURL(file));
    setLogoFile(file);
    setErrors((current) => ({ ...current, logoDocument: undefined }));
  };

  const clearLogoFile = () => {
    if (logoPreview) URL.revokeObjectURL(logoPreview);
    setLogoPreview(null);
    setLogoFile(null);
  };

  // -- Save / cancel -------------------------------------------------------
  const save = async () => {
    const found = validate(values, rule, { proofDoc, proofFile });
    if (Object.keys(found).length) {
      setErrors(found);
      throw new Error("Please fix the highlighted fields.");
    }

    try {
      // Upload new files first; keep their ids so a retry doesn't re-upload.
      let proof = proofDoc;
      if (proofFile) {
        proof = await uploadCompanyDocument(company._id, proofFile, {
          category: proofCategoryFor(values.entityType, values.registrationProofOption),
          number: values.registrationNumber,
        });
        setProofDoc(proof);
        setProofFile(null);
      }

      let logo = logoDoc;
      if (logoFile) {
        logo = await uploadCompanyDocument(company._id, logoFile, { category: "logo" });
        setLogoDoc(logo);
        clearLogoFile();
      }

      const updated = await saveBasicSection(company._id, {
        ...values,
        registrationProofDocument: proof?._id || null,
        logoDocument: logo?._id || null,
      });

      const next = fromCompany(updated);
      setBaseline(next);
      setValues(next.values);
      setProofDoc(next.proof);
      setLogoDoc(next.logo);
      setErrors({});
      setOcrRows(null);
      ocr.reset();
      return updated;
    } catch (error) {
      const fields = serverFieldErrors(error);
      if (fields) setErrors(fields);
      throw error;
    }
  };

  const cancel = () => {
    setValues(baseline.values);
    setProofDoc(baseline.proof);
    setProofFile(null);
    setLogoDoc(baseline.logo);
    clearLogoFile();
    setErrors({});
    setOcrRows(null);
    ocr.reset();
    setFilled(null);
  };

  useSectionBridge({ dirty, save, cancel, setDirty, registerActions });

  // -- Render --------------------------------------------------------------
  const option = values.registrationProofOption;
  const regLabel = registrationLabel(values.entityType, option);
  const regExample = registrationExample(values.entityType, option);
  const regCheck = rule ? validateProofNumber(values.registrationNumber, rule.number) : { ok: true };
  const needsOption = Boolean(rule?.options && !rule.option);
  const regHint = needsOption
    ? { hint: "Choose the registration proof in Step 1 first." }
    : values.registrationNumber && regCheck.ok && regExample
      ? { hint: "Format looks right", hintTone: "ok" }
      : { hint: regExample };

  // Step 1 upload: hint and required flag from ENTITY_PROOF; the document
  // it asks for leads the hint (the label is always "Registration proof").
  const proofField = rule?.proof
    ? { hint: [rule.proof.title, rule.proof.hint].filter(Boolean).join(": "), required: rule.proof.required }
    : needsOption
      ? { hint: "Choose the document first.", required: true }
      : {
          hint: "Certificate of Incorporation, LLP or other registration certificate. Details are read from it and offered below. Choose the type of entity in Step 2 to see exactly which document is needed.",
          required: true,
        };

  const leaveIfSaved = (event) => {
    if (dirty && !window.confirm("You have unsaved changes in this section. Leave without saving?")) event.preventDefault();
  };

  const operational = ["active", "under_closure"].includes(values.companyStatus);
  const logoSrc = logoPreview || storedLogoUrl || company.logo || "";

  return (
    <div className="space-y-6">
      <section aria-labelledby="basic-proof" className="card space-y-4 p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id="basic-proof" className="cp-heading">
            <span className="text-indigo-700">Step 1</span> · Logo and registration proof
          </h3>
          {proofDoc && !proofFile && (
            <DocumentButton companyId={company._id} document={proofDoc} label="View current file" onError={setNotice} />
          )}
        </div>

        {rule?.options && (
          <div className="max-w-md">
            <FormField
              field={{
                name: "registrationProofOption",
                label: "Which document proves the registration?",
                kind: "select",
                required: true,
                options: rule.options.map((item) => ({ value: item.value, label: item.label })),
                hint: "A proprietorship has no incorporation certificate. Upload one of these.",
              }}
              value={option}
              error={errors.registrationProofOption}
              onChange={(name, value) => {
                setField(name, value);
                setErrors((current) => ({ ...current, registrationNumber: undefined, registrationProofDocument: undefined }));
              }}
            />
          </div>
        )}

        {/* Logo and registration proof side by side; two rows on narrow screens. */}
        <div className="flex flex-wrap items-start gap-4">
          <div className="w-[300px] max-w-full">
            <FormField
              field={{
                name: "logoDocument",
                label: "Logo",
                kind: "file",
                hint: `JPG, PNG or WEBP, at least ${MIN_LOGO_PX} × ${MIN_LOGO_PX} px, up to 5 MB.`,
              }}
              value={logoFile || storedFile(logoDoc)}
              error={errors.logoDocument}
              onChange={(name, file) => chooseLogo(file)}
              fileProps={{
                accept: IMAGE_ACCEPT,
                mimeTypes: IMAGE_MIME_TYPES,
                limitsText: "JPG, PNG or WEBP · up to 5 MB",
                compact: true,
                preview: <CompanyLogo name={values.name} logo={logoSrc} size="sm" />,
              }}
            />
            {(logoFile || logoDoc) && (
              <button
                type="button"
                className="mt-1 text-xs font-medium text-slate-500 hover:text-red-700"
                onClick={() => (logoFile ? clearLogoFile() : setLogoDoc(null))}
              >
                {logoFile ? "Undo logo change" : "Remove logo"}
              </button>
            )}
          </div>

          <div className="w-[420px] max-w-full">
            <FormField
              field={{
                name: "registrationProofDocument",
                kind: "file",
                ocr: true,
                ...proofField,
                label: "Registration proof · upload first",
              }}
              value={proofFile || storedFile(proofDoc)}
              error={errors.registrationProofDocument}
              disabled={needsOption}
              onChange={(name, file) => chooseProof(file)}
              fileProps={{ compact: true }}
            />
            <OcrAdvice className="mt-1" />
          </div>
        </div>

        {notice && <p role="alert" className="text-sm text-red-700">{notice}</p>}

        <OcrPanel
          ocr={ocr}
          rows={ocrRows}
          onApply={applyOcr}
          onRetry={proofFile ? () => chooseProof(proofFile) : undefined}
          onDiscard={() => {
            setOcrRows(null);
            ocr.reset();
          }}
          note="Apply selected fills the fields below (and pre-fills the “Goes to” sections); nothing is saved until you save the section."
        />

        {forwarded.length > 0 && (
          <InfoBanner>
            Values for <strong>{forwarded.join(" and ")}</strong> are waiting there: open{" "}
            {forwarded.length === 1 ? "that section" : "those sections"} to check them. They're saved only when you
            save {forwarded.length === 1 ? "it" : "each one"}.
          </InfoBanner>
        )}

        {proofDoc && !proofFile && proofDoc.category === "certificate_of_incorporation" && (
          <InfoBanner>
            Legal name, date of incorporation and PAN can be read from this file in the{" "}
            <strong>Legal &amp; addresses</strong> and <strong>Tax &amp; registrations</strong> sections.
          </InfoBanner>
        )}
      </section>

      <section ref={detailsRef} aria-labelledby="basic-details" className="card scroll-mt-6 space-y-6 p-6">
        <h3 id="basic-details" className="cp-heading">
          <span className="text-indigo-700">Step 2</span> · Check and complete
        </h3>

        <FieldGrid>
          <div className={highlight("name")}>
            <FormField
              field={{ name: "name", label: "Display name", rule: "orgName", required: true, maxLength: 180 }}
              value={values.name}
              error={errors.name}
              onChange={setField}
            />
          </div>
          <div className={highlight("entityType")}>
            <FormField
              field={{ name: "entityType", label: "Type of entity", kind: "select", required: true, options: ENTITY_TYPES }}
              value={values.entityType}
              error={errors.entityType}
              onChange={(name, value) => {
                setField(name, value);
                // The proof option only exists for some types (proprietorship).
                if (!ENTITY_PROOF[value]?.options) setValues((current) => ({ ...current, registrationProofOption: "" }));
                setErrors((current) => ({
                  ...current,
                  registrationNumber: undefined,
                  registrationProofDocument: undefined,
                  registrationProofOption: undefined,
                }));
              }}
            />
          </div>
          <div className={highlight("registrationNumber")}>
            <FormField
              field={{
                name: "registrationNumber",
                label: regLabel,
                required: rule ? Boolean(rule.number?.required) || needsOption : true,
                readOnly: needsOption,
                ocr: true,
                mono: true,
                maxLength: 60,
                autoComplete: "off",
                ...regHint,
              }}
              value={values.registrationNumber}
              error={errors.registrationNumber}
              onChange={(name, value) => setField(name, value.toUpperCase())}
            />
          </div>
          <div className={highlight("companyStatus")}>
            <FormField
              field={{
                name: "companyStatus",
                label: "Company status",
                kind: "select",
                required: true,
                options: COMPANY_STATUSES,
                hint: operational ? undefined : "This company will be hidden from the other organization pages.",
                hintTone: operational ? undefined : "warn",
              }}
              value={values.companyStatus}
              error={errors.companyStatus}
              onChange={setField}
            />
          </div>
        </FieldGrid>
      </section>

      {rule?.supporting?.length > 0 && (
        <section aria-labelledby="basic-supporting" className="card space-y-3 p-6">
          <div>
            <h3 id="basic-supporting" className="cp-heading">
              Supporting documents <span className="text-sm font-normal text-slate-500">(optional)</span>
            </h3>
            <p className="text-sm text-slate-500">
              Not needed to complete this section. Keep them in Documents so they're to hand.
            </p>
          </div>
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {rule.supporting.map((item) => {
              const present = onFile?.has(item.category);
              return (
                <li key={item.category} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2 text-sm">
                  <span className="flex items-center gap-2 text-slate-700">
                    {present ? (
                      <CheckCircle2 size={16} aria-hidden="true" className="text-emerald-600" />
                    ) : (
                      <Circle size={16} aria-hidden="true" className="text-slate-300" />
                    )}
                    {item.title}
                    <span className="sr-only">{present ? "(on file)" : "(not on file)"}</span>
                  </span>
                  <Link
                    to={`${companySectionPath(company._id, "documents")}?category=${item.category}`}
                    onClick={leaveIfSaved}
                    className="font-medium text-indigo-700 hover:underline"
                  >
                    {present ? "View or add in Documents" : "Add in Documents"}
                    <span className="sr-only">: {item.title}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
