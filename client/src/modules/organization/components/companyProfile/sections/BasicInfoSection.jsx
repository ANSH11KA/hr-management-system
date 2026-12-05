import { useEffect, useRef, useState } from "react";

import FormField, { FieldGrid } from "../../../../../components/form/FormField";
import InfoBanner from "../../../../../components/form/InfoBanner";
import { IMAGE_ACCEPT, IMAGE_MIME_TYPES, formatBytes } from "../../../../../components/form/uploadLimits";
import useOcr from "../../../../../hooks/useOcr";
import CompanyLogo from "../CompanyLogo";
import DocumentButton from "./DocumentButton";
import OcrPanel from "./OcrPanel";
import useSectionBridge from "../../../hooks/useSectionBridge";
import useCompanyDocumentUrl from "../../../hooks/useCompanyDocumentUrl";
import {
  COMPANY_STATUSES,
  ENTITY_TYPES,
  proofCategoryFor,
  registrationExample,
  registrationLabel,
} from "../../../config/companyOptions";
import { CIN_ENTITY_TYPES, validateRegistrationNumber } from "../../../utils/companyValidators.js";
import { extractCompanyFields } from "../../../utils/companyOcrExtract.js";
import {
  saveBasicSection,
  serverFieldErrors,
  uploadCompanyDocument,
} from "../../../services/companyProfileService";

const MIN_LOGO_PX = 256;

const fromCompany = (company) => ({
  values: {
    name: company.name || "",
    entityType: company.entityType || "",
    registrationNumber: company.registrationNumber || "",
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

const validate = (values) => {
  const errors = {};
  if (!values.name.trim()) errors.name = "Enter the display name.";
  if (!values.entityType) errors.entityType = "Select the type of entity.";
  const registration = validateRegistrationNumber(values.registrationNumber, values.entityType);
  if (!registration.ok) errors.registrationNumber = registration.error;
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

  const highlight = (name) =>
    `rounded-lg transition-shadow duration-500 ${
      filled?.includes(name) ? "ring-2 ring-indigo-300 ring-offset-4 ring-offset-white" : ""
    }`;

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

  // -- Registration proof + OCR ---------------------------------------
  const buildOcrRows = (text, current) => {
    const found = extractCompanyFields(text);
    const candidate =
      current.entityType === "llp"
        ? found.llpin
        : CIN_ENTITY_TYPES.includes(current.entityType)
          ? found.cin
          : found.cin || found.llpin;

    if (!candidate) return [];
    const check = validateRegistrationNumber(candidate, current.entityType);
    return [
      {
        field: "registrationNumber",
        label: registrationLabel(current.entityType),
        extracted: candidate,
        current: current.registrationNumber,
        error: check.ok ? null : check.error,
      },
    ];
  };

  const chooseProof = async (file) => {
    setProofFile(file);
    setErrors((current) => ({ ...current, registrationProofDocument: undefined }));
    setOcrRows(null);
    const snapshot = values;
    const text = await ocr.run(file);
    if (text !== null) setOcrRows(buildOcrRows(text, snapshot));
  };

  const applyOcr = (picked) => {
    setValues((current) => ({ ...current, ...picked }));
    setErrors((current) => ({ ...current, registrationNumber: undefined }));
    setOcrRows(null);
    ocr.reset();
    setFilled(Object.keys(picked));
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
    const found = validate(values);
    if (Object.keys(found).length) {
      setErrors(found);
      throw new Error("Please fix the highlighted fields.");
    }

    try {
      // Upload new files first; keep their ids so a retry doesn't re-upload.
      let proof = proofDoc;
      if (proofFile) {
        proof = await uploadCompanyDocument(company._id, proofFile, {
          category: proofCategoryFor(values.entityType),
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
  const regLabel = registrationLabel(values.entityType);
  const regCheck = validateRegistrationNumber(values.registrationNumber, values.entityType);
  const regHint =
    values.registrationNumber && regCheck.ok && registrationExample(values.entityType)
      ? { hint: "Format looks right", hintTone: "ok" }
      : { hint: registrationExample(values.entityType) };

  const operational = ["active", "under_closure"].includes(values.companyStatus);
  const logoSrc = logoPreview || storedLogoUrl || company.logo || "";

  return (
    <div className="space-y-6">
      <section aria-labelledby="basic-logo" className="card space-y-6 p-6">
        <h3 id="basic-logo" className="text-base font-semibold text-slate-900">
          Logo
        </h3>

        <div className="flex flex-wrap items-start gap-4">
          <CompanyLogo name={values.name} logo={logoSrc} />
          <div className="min-w-0 flex-1 basis-[280px]">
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
              fileProps={{ accept: IMAGE_ACCEPT, mimeTypes: IMAGE_MIME_TYPES, limitsText: "JPG, PNG or WEBP · up to 5 MB" }}
            />
            {(logoFile || logoDoc) && (
              <button
                type="button"
                className="mt-1.5 text-xs font-medium text-slate-500 hover:text-red-700"
                onClick={() => (logoFile ? clearLogoFile() : setLogoDoc(null))}
              >
                {logoFile ? "Undo logo change" : "Remove logo"}
              </button>
            )}
          </div>
        </div>
      </section>

      <section aria-labelledby="basic-proof" className="card space-y-4 p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id="basic-proof" className="text-base font-semibold text-slate-900">
            <span className="text-indigo-700">Step 1</span> · Upload first
          </h3>
          {proofDoc && !proofFile && (
            <DocumentButton companyId={company._id} document={proofDoc} label="View current file" onError={setNotice} />
          )}
        </div>

        <FormField
          field={{
            name: "registrationProofDocument",
            label: "Registration proof",
            kind: "file",
            required: true,
            ocr: true,
            fullWidth: true,
            hint: "Certificate of Incorporation, LLP or other registration certificate. Details are read from it and offered below.",
          }}
          value={proofFile || storedFile(proofDoc)}
          error={errors.registrationProofDocument}
          onChange={(name, file) => chooseProof(file)}
        />

        {notice && <p role="alert" className="text-sm text-red-700">{notice}</p>}

        <OcrPanel
          ocr={ocr}
          rows={ocrRows}
          onApply={applyOcr}
          onDiscard={() => {
            setOcrRows(null);
            ocr.reset();
          }}
          note="Apply selected fills the fields below; nothing is saved until you save the section."
        />

        {proofDoc && !proofFile && (
          <InfoBanner>
            Legal name, date of incorporation and PAN can be read from this file in the{" "}
            <strong>Legal &amp; addresses</strong> and <strong>Tax &amp; registrations</strong> sections.
          </InfoBanner>
        )}
      </section>

      <section ref={detailsRef} aria-labelledby="basic-details" className="card scroll-mt-6 space-y-6 p-6">
        <h3 id="basic-details" className="text-base font-semibold text-slate-900">
          <span className="text-indigo-700">Step 2</span> · Check and complete
        </h3>

        <FieldGrid>
          <div className={highlight("name")}>
            <FormField
              field={{ name: "name", label: "Display name", required: true, maxLength: 180 }}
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
                setErrors((current) => ({ ...current, registrationNumber: undefined }));
              }}
            />
          </div>
          <div className={highlight("registrationNumber")}>
            <FormField
              field={{
                name: "registrationNumber",
                label: regLabel,
                required: true,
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
    </div>
  );
}
