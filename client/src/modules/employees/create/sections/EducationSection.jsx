import { EducationEditor } from "../../../../components/employeeBackground/BackgroundEditors";
import { SectionCard, StillNeeded } from "./SectionCard";

// 6 Education (optional): one entry per qualification, each with its
// certificate (read in the browser to suggest the details).
export default function EducationSection({ form, bind, update, needed, bgFiles, setBgFile }) {
  const employeeName = [form.personal.firstName, form.personal.middleName, form.personal.lastName].filter(Boolean).join(" ");
  return (
    <div className="space-y-4">
      <SectionCard title="Qualifications" description="Add each qualification. A certificate is read to suggest its details; nothing is filled until you choose.">
        <EducationEditor
          background={form.background}
          bind={(path) => bind(`background.${path}`)}
          set={(path, value) => update(`background.${path}`, value)}
          files={bgFiles}
          setFile={setBgFile}
          employeeName={employeeName}
        />
      </SectionCard>
      <p className="text-xs text-slate-500">Files are uploaded when the employee is created; a saved draft keeps the details but not the files.</p>
      <StillNeeded items={needed} />
    </div>
  );
}
