import { ExperienceEditor } from "../../../../components/employeeBackground/BackgroundEditors";
import { SectionCard, StillNeeded } from "./SectionCard";

// 7 Previous employment and references. A fresher needs neither.
export default function ExperienceSection({ form, bind, update, needed, bgFiles, setBgFile }) {
  return (
    <div className="space-y-4">
      <SectionCard title="Experience">
        <ExperienceEditor
          background={form.background}
          bind={(path) => bind(`background.${path}`)}
          set={(path, value) => update(`background.${path}`, value)}
          files={bgFiles}
          setFile={setBgFile}
        />
      </SectionCard>
      <StillNeeded items={needed} />
    </div>
  );
}
