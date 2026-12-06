import { useEffect, useState } from "react";

import FormField, { FieldGrid } from "../../../../components/form/FormField";
import { errMsg } from "../../../../api";
import { ifscError } from "../../ocr/chequeExtract";
import DocumentReader from "../components/DocumentReader";
import CrossChecks from "../components/CrossChecks";
import { lookupIfsc } from "../employeeCreateService";
import { ACCOUNT_TYPES } from "../formModel";
import { SectionCard, StillNeeded } from "./SectionCard";

// 5 Bank & statutory. A cancelled cheque fills the bank details; the IFSC
// is looked up for the bank, branch and its MICR; the account number is
// typed a second time (never pasted from the cheque read).
export default function BankSection({ form, update, setForm, check }) {
  const { bank, statutory } = form;
  const [ifscHint, setIfscHint] = useState(null);

  const ifsc = String(bank.ifscCode || "").trim().toUpperCase();
  useEffect(() => {
    if (ifsc.length !== 11 || ifscError(ifsc)) return undefined;
    let ignore = false;
    const timer = setTimeout(() => {
      lookupIfsc(ifsc)
        .then((result) => {
          if (ignore) return;
          setForm((current) => {
            if (String(current.bank.ifscCode).trim().toUpperCase() !== ifsc) return current;
            return {
              ...current,
              bank: { ...current.bank, bankName: result.bank || current.bank.bankName, branchName: result.branch || current.bank.branchName },
              reads: { ...current.reads, branch: { ifsc, micr: result.micr || "", bank: result.bank, branch: result.branch } },
            };
          });
          setIfscHint({ tone: "ok", text: [result.bank, result.branch, result.city].filter(Boolean).join(" · ") });
        })
        .catch((error) => !ignore && setIfscHint({ tone: "warn", text: errMsg(error) }));
    }, 350);
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [ifsc, setForm]);

  const bankField = (name, label, extra = {}) => (
    <FormField
      id={`bank-${name}`}
      field={{ name, label, ...extra }}
      value={bank[name]}
      error={check.errors[`bank.${name}`]}
      onChange={(_, value) => update(`bank.${name}`, value)}
    />
  );
  const statField = (name, label, extra = {}) => (
    <FormField
      id={`statutory-${name}`}
      field={{ name, label, ...extra }}
      value={statutory[name]}
      error={check.errors[`statutory.${name}`]}
      onChange={(_, value) => update(`statutory.${name}`, value)}
    />
  );

  const branchMicr = form.reads?.branch?.ifsc === ifsc ? form.reads.branch.micr : "";

  return (
    <div className="space-y-4">
      <SectionCard title="Salary account" description="Read a cancelled cheque, or type the details.">
        <DocumentReader kind="cheque" form={form} onApply={setForm} />
        <FieldGrid>
          {bankField("accountHolderName", "Account holder name", { required: true, size: "l", autoComplete: "off" })}
          {bankField("ifscCode", "IFSC", {
            name: "ifsc",
            required: true,
            mono: true,
            maxLength: 11,
            hint: ifsc.length === 11 && !ifscError(ifsc) ? ifscHint?.text : undefined,
            hintTone: ifscHint?.tone,
          })}
          {bankField("bankName", "Bank", { size: "m" })}
          {bankField("branchName", "Branch", { size: "m" })}
          {bankField("accountNumber", "Account number", { required: true, mono: true, inputMode: "numeric", autoComplete: "off" })}
          <FormField
            id="bank-confirmAccountNumber"
            field={{
              name: "confirmAccountNumber",
              label: "Account number again",
              required: true,
              mono: true,
              inputMode: "numeric",
              autoComplete: "off",
              hint: "Type it again to confirm.",
            }}
            value={bank.confirmAccountNumber}
            error={check.errors["bank.confirmAccountNumber"]}
            onChange={(_, value) => update("bank.confirmAccountNumber", value)}
          />
          {bankField("micr", "MICR", {
            size: "s",
            mono: true,
            maxLength: 9,
            inputMode: "numeric",
            hint: branchMicr ? `The branch's MICR: ${branchMicr}` : undefined,
          })}
          {bankField("accountType", "Account type", { kind: "select", options: ACCOUNT_TYPES, size: "s" })}
        </FieldGrid>
        <CrossChecks form={form} ids={["cheque-employee-name", "micr-branch"]} />
      </SectionCard>

      <SectionCard title="Statutory">
        <FieldGrid>
          {statField("pfApplicable", "PF applicable", { kind: "checkbox", size: "s" })}
          {statField("uan", "UAN", { size: "s", mono: true, maxLength: 12, inputMode: "numeric" })}
          {statField("pfNumber", "PF number", { size: "l", mono: true })}
        </FieldGrid>
        <FieldGrid>
          {statField("esicApplicable", "ESIC applicable", { kind: "checkbox", size: "s" })}
          {statField("esicNumber", "ESIC number", { size: "m", mono: true, maxLength: 17, inputMode: "numeric" })}
        </FieldGrid>
      </SectionCard>

      <StillNeeded check={check} />
    </div>
  );
}
