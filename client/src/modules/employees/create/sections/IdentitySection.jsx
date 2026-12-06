import { ShieldCheck } from "lucide-react";

import FormField, { FieldGrid } from "../../../../components/form/FormField";
import DocumentReader from "../components/DocumentReader";
import CrossChecks from "../components/CrossChecks";
import { SectionCard, StillNeeded } from "./SectionCard";

const SOURCE_TEXT = {
  "secure-qr": "from the Secure QR",
  "legacy-qr": "from the QR",
  ocr: "read from the card",
  manual: "typed in",
};

// 2 Identity: Aadhaar (last 4 digits only) and PAN.
export default function IdentitySection({ form, update, setForm, check }) {
  const { identity } = form;

  return (
    <div className="space-y-4">
      <SectionCard
        title="Aadhaar"
        description="Only the last 4 digits are stored and shown. A full number read from the card is checked (Verhoeff) and then discarded."
      >
        <DocumentReader kind="aadhaar" form={form} onApply={setForm} />
        <FieldGrid>
          <FormField
            id="identity-aadhaarLast4"
            field={{
              name: "aadhaarLast4",
              label: "Aadhaar, last 4 digits",
              required: true,
              size: "s",
              inputMode: "numeric",
              maxLength: 4,
              mono: true,
              autoComplete: "off",
              hint: identity.aadhaarLast4
                ? `XXXX XXXX ${identity.aadhaarLast4}${identity.aadhaarSource ? ` · ${SOURCE_TEXT[identity.aadhaarSource] || ""}` : ""}`
                : "Don't type the full number.",
            }}
            value={identity.aadhaarLast4}
            error={check.errors["identity.aadhaarLast4"]}
            onChange={(_, value) => {
              const digits = String(value).replace(/\D/g, "").slice(-4);
              setForm((current) => ({ ...current, identity: { ...current.identity, aadhaarLast4: digits, aadhaarSource: "manual" } }));
            }}
          />
        </FieldGrid>
      </SectionCard>

      <SectionCard title="PAN" description="An individual's PAN: the 4th letter is P.">
        <DocumentReader kind="pan" form={form} onApply={setForm} />
        <FieldGrid>
          <FormField
            id="identity-panNumber"
            field={{ name: "pan", label: "PAN", required: true, mono: true, maxLength: 10, autoComplete: "off", placeholder: "ABCPE1234F" }}
            value={identity.panNumber}
            error={check.errors["identity.panNumber"]}
            onChange={(_, value) => update("identity.panNumber", String(value).toUpperCase().replace(/\s/g, ""))}
          />
        </FieldGrid>
      </SectionCard>

      <SectionCard
        title="Cross-checks"
        description="Compares what the documents say. A mismatch doesn't block creating the employee; check it with them."
        aside={<ShieldCheck size={18} className="text-slate-400" aria-hidden="true" />}
      >
        <CrossChecks form={form} ids={["aadhaar-pan-name", "aadhaar-pan-dob"]} />
        {!form.reads?.aadhaar && !form.reads?.pan && (
          <p className="text-sm text-slate-500">Read both the Aadhaar and the PAN card to compare their name and date of birth.</p>
        )}
      </SectionCard>

      <StillNeeded check={check} />
    </div>
  );
}
