import { useEffect, useState } from "react";

import { FieldGrid } from "../../../../components/form/FormField";
import { errMsg } from "../../../../api";
import { RULES } from "../../../../shared/fieldRules";
import { lookupIfsc } from "../employeeCreateService";
import { ACCOUNT_TYPES } from "../formModel";
import Field from "./Field";
import { SectionCard, StillNeeded } from "./SectionCard";

// 5 Bank & statutory. The cancelled cheque (read under Identity) fills the
// bank details; the IFSC is looked up for the bank, branch and its MICR
// (which verifies the cheque's MICR); the account number is typed a
// second time.
export default function BankSection({ form, bind, setForm, needed }) {
  const { bank } = form;
  const [ifscHint, setIfscHint] = useState(null);

  const ifsc = String(bank.ifscCode || "").trim().toUpperCase();
  useEffect(() => {
    if (ifsc.length !== 11 || RULES.ifsc.check(ifsc)) return undefined;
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

  const bankField = (name, label, extra = {}) => <Field bind={bind} path={`bank.${name}`} label={label} {...extra} />;
  const statField = (name, label, extra = {}) => <Field bind={bind} path={`statutory.${name}`} label={label} {...extra} />;

  const branchMicr = form.reads?.branch?.ifsc === ifsc ? form.reads.branch.micr : "";

  return (
    <div className="space-y-4">
      <SectionCard title="Salary account" description="Read the cancelled cheque under Identity, or type the details.">
        <FieldGrid>
          {bankField("accountHolderName", "Account holder name", { size: "l" })}
          {bankField("ifscCode", "IFSC", {
            mono: true,
            hint: ifsc.length === 11 && !RULES.ifsc.check(ifsc) ? ifscHint?.text : undefined,
            hintTone: ifscHint?.tone,
          })}
          {bankField("bankName", "Bank", { size: "m" })}
          {bankField("branchName", "Branch", { size: "m" })}
          {bankField("accountNumber", "Account number", { mono: true })}
          {bankField("confirmAccountNumber", "Account number again", { mono: true, inputMode: "numeric", maxLength: 18, hint: "Type it again to confirm (don't paste)." })}
          {bankField("micr", "MICR", {
            size: "s",
            mono: true,
            hint: branchMicr ? `The branch's MICR: ${branchMicr}` : undefined,
          })}
          {bankField("accountType", "Account type", { kind: "select", options: ACCOUNT_TYPES, size: "s" })}
        </FieldGrid>
      </SectionCard>

      <SectionCard title="Statutory">
        <FieldGrid>
          {statField("pfApplicable", "PF applicable", { kind: "checkbox", size: "s" })}
          {statField("uan", "UAN", { size: "s", mono: true })}
          {statField("pfNumber", "PF number", { size: "l", mono: true, maxLength: 26, placeholder: "MHBAN00000640000000125" })}
        </FieldGrid>
        <FieldGrid>
          {statField("esicApplicable", "ESIC applicable", { kind: "checkbox", size: "s" })}
          {statField("esicNumber", "ESIC IP number", { size: "s", mono: true })}
        </FieldGrid>
      </SectionCard>

      <StillNeeded items={needed} />
    </div>
  );
}
