import FileDrop from "../../../../components/form/FileDrop";
import { FieldGrid } from "../../../../components/form/FormField";
import { IMAGE_ACCEPT, IMAGE_MIME_TYPES } from "../../../../components/form/uploadLimits";
import { PHOTO_PICK_MAX_BYTES, shrinkPhoto } from "../../../../utils/shrinkImage";
import DocumentReader from "../components/DocumentReader";
import ReadResults from "../components/ReadResults";
import Field from "./Field";
import { SectionCard, StillNeeded } from "./SectionCard";

// 1 Identity: the uploads (Aadhaar, PAN, cancelled cheque, photo). What
// they say fills every tab, verified where the documents agree.
export default function IdentitySection({ bind, rows, onRead, onChoose, photo, setPhoto, needed }) {
  return (
    <div className="space-y-4">
      <SectionCard
        title="Documents"
        description="Read in your browser. Details that read cleanly, pass their checks and agree across documents are filled in and marked Verified; anything else is left for you to check."
      >
        <div className="grid gap-4 md:grid-cols-3">
          <DocumentReader kind="aadhaar" onRead={onRead} />
          <DocumentReader kind="pan" onRead={onRead} />
          <DocumentReader kind="cheque" onRead={onRead} />
        </div>
        <ReadResults rows={rows} onChoose={onChoose} />
      </SectionCard>

      <SectionCard title="Identity numbers" description="Only the last 4 Aadhaar digits are stored. A full number is checked (Verhoeff) and then cut to its last 4.">
        <FieldGrid>
          <Field bind={bind} path="identity.aadhaarLast4" label="Aadhaar" size="s" mono placeholder="XXXX XXXX 1234" />
          <Field bind={bind} path="identity.panNumber" label="PAN" size="s" mono placeholder="ABCPE1234F" />
          <Field bind={bind} path="identity.passportNumber" label="Passport number" size="s" mono placeholder="K1234567" />
          <Field bind={bind} path="identity.voterId" label="Voter ID" size="s" mono placeholder="ABC1234567" />
          <Field bind={bind} path="identity.drivingLicence" label="Driving licence" size="m" mono placeholder="MH0220110012345" />
        </FieldGrid>
      </SectionCard>

      <SectionCard title="Profile photo" description="Optional. Kept in this tab until the employee is created.">
        <FileDrop
          id="profile-photo"
          value={photo}
          onChange={async (file) => setPhoto(await shrinkPhoto(Array.isArray(file) ? file[0] : file))}
          accept={IMAGE_ACCEPT}
          mimeTypes={IMAGE_MIME_TYPES}
          maxBytes={PHOTO_PICK_MAX_BYTES}
          limitsText="JPG, PNG or WEBP · made smaller (512 px) before upload"
          prompt="Drop a photo"
          compact
        />
        {photo && (
          <button type="button" className="text-sm text-red-700 hover:underline" onClick={() => setPhoto(null)}>
            Remove photo
          </button>
        )}
      </SectionCard>

      <StillNeeded items={needed} />
    </div>
  );
}
