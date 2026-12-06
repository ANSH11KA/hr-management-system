import mongoose from "mongoose";

// An unfinished Create employee form, autosaved. Kept apart from Employee
// so that jobs and lists that read employees never see half-filled ones.
//
// data: the form as JSON, encrypted with EMPLOYEE_DATA_KEY (it holds
// personal, bank and identity details). Never a full Aadhaar number or a
// password (employeeDraftService.sanitizeDraftData). Uploaded files are not
// part of a draft.
// revision: bumped on every save; a save with an older revision is
// refused (two tabs editing the same draft).
const employeeDraftSchema = new mongoose.Schema(
  {
    data: { type: String, required: true, select: false },
    revision: { type: Number, default: 1 },

    // Shown in the drafts list (not secret).
    displayName: { type: String, trim: true, maxlength: 200, default: "" },
    employeeCode: { type: String, trim: true, maxlength: 50, default: "" },
    sectionStatus: { type: mongoose.Schema.Types.Mixed, default: {} },

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

employeeDraftSchema.index({ updatedAt: -1 });

export default mongoose.models.EmployeeDraft || mongoose.model("EmployeeDraft", employeeDraftSchema);
