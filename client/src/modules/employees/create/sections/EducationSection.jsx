import EducationTabs from "../../../../components/employeeBackground/EducationTabs";
import { RESUME_FILE_KEY } from "../formModel";
import { SectionCard, StillNeeded } from "./SectionCard";

// 6 Education (optional): tabs by level (High School ... Post Doctorate),
// Certifications and Resume. Each qualification's certificate is read to
// suggest its details; nothing is filled until HR chooses.
export default function EducationSection({ form, bind, update, needed, bgFiles, setBgFile }) {
  const employeeName = [form.personal.firstName, form.personal.middleName, form.personal.lastName].filter(Boolean).join(" ");
  return (
    <div className="space-y-4">
      <SectionCard title="Education" description="Open a tab to add entries for that level. No tab is required. A certificate is read to suggest its details; nothing is filled until you choose.">
        <EducationTabs
          background={form.background}
          bind={(path) => bind(`background.${path}`)}
          set={(path, value) => update(`background.${path}`, value)}
          files={bgFiles}
          setFile={setBgFile}
          employeeName={employeeName}
          resume={{
            pending: bgFiles[RESUME_FILE_KEY] || null,
            onChoose: (file) => setBgFile(RESUME_FILE_KEY, file),
            onRemove: () => setBgFile(RESUME_FILE_KEY, null),
            idPrefix: "f-background-resume",
          }}
        />
      </SectionCard>
      <p className="text-xs text-slate-500">Files are uploaded when the employee is created; a saved draft keeps the details but not the files.</p>
      <StillNeeded items={needed} />
    </div>
  );
}
