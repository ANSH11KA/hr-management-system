import mongoose from "mongoose";

import { DSC_PORTALS, DSC_TYPES, SIGNATORY_DESIGNATIONS } from "../utils/companyProfileConstants.js";

// Authorised signatories and their DSC (spec §4/06).
// The PAN is encrypted at rest; only the masked form is returned. Private
// keys stay on the USB token: nothing here can hold one.
const companySignatorySchema = new mongoose.Schema(
  {
    company: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true, index: true },
    name: { type: String, trim: true, required: true },
    designation: { type: String, enum: SIGNATORY_DESIGNATIONS, default: "director" },
    // DIN / DPIN for directors and LLP partners (optional).
    din: { type: String, trim: true, default: "" },
    panEncrypted: { type: String, default: "" },
    // e.g. "ABCDE••••F"
    panMasked: { type: String, default: "" },
    officialEmail: { type: String, trim: true, lowercase: true, default: "" },
    mobile: { type: String, trim: true, default: "" },

    dscType: { type: String, enum: [...DSC_TYPES, ""], default: "" },
    dscCertificateNo: { type: String, trim: true, default: "" },
    // YYYY-MM-DD.
    dscIssuedOn: { type: String, default: "" },
    dscValidTill: { type: String, default: "" },
    dscPortals: { type: [{ type: String, enum: DSC_PORTALS }], default: [] },

    authorisationDocument: { type: mongoose.Schema.Types.ObjectId, ref: "CompanyDocument", default: null },

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

companySignatorySchema.index({ dscValidTill: 1 }, { name: "signatory_dsc_expiry" });

const CompanySignatory =
  mongoose.models.CompanySignatory || mongoose.model("CompanySignatory", companySignatorySchema);

export default CompanySignatory;
