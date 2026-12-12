
import mongoose from "mongoose";

import { EXIT_TYPES, LIFECYCLE_ACTIONS, LIFECYCLE_STAGES } from "../services/lifecycleRules.js";

// Address details. The form is the shared <AddressFields> (client
// components/form/addressMapping.js maps its fields to these keys).
const addressSchema = new mongoose.Schema(
  {
    addressLine: {
      type: String,
      trim: true,
      maxlength: 300,
      default: "",
    },
    addressLine2: { type: String, trim: true, maxlength: 300, default: "" },
    locality: { type: String, trim: true, maxlength: 100, default: "" },
    city: { type: String, trim: true, default: "" },
    district: { type: String, trim: true, maxlength: 100, default: "" },
    state: { type: String, trim: true, default: "" },
    country: { type: String, trim: true, default: "India" },
    pincode: { type: String, trim: true, default: "" },
  },
  { _id: false }
);

// Employment lifecycle (services/lifecycleRules.js). Dates are business
// dates "YYYY-MM-DD" (IST).
const lifecycleEventSchema = new mongoose.Schema(
  {
    action: { type: String, enum: LIFECYCLE_ACTIONS, required: true },
    fromStage: { type: String, enum: LIFECYCLE_STAGES, required: true },
    toStage: { type: String, enum: LIFECYCLE_STAGES, required: true },
    effectiveDate: { type: String, default: null },
    reason: { type: String, trim: true, maxlength: 1000, default: "" },
    by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    at: { type: Date, default: Date.now },
  },
  { _id: true }
);

const previousStintSchema = new mongoose.Schema(
  {
    joiningDate: { type: String, default: null },
    lastWorkingDate: { type: String, default: null },
    exitDate: { type: String, default: null },
    exitType: { type: String, enum: [...EXIT_TYPES, null], default: null },
    exitReason: { type: String, trim: true, maxlength: 1000, default: "" },
  },
  { _id: false }
);

const employmentSchema = new mongoose.Schema(
  {
    stage: { type: String, enum: [...LIFECYCLE_STAGES, null], default: null },
    probationEndDate: { type: String, default: null },
    confirmationDate: { type: String, default: null },
    stageBeforeNotice: { type: String, enum: ["probation", "confirmed", null], default: null },
    noticeStartDate: { type: String, default: null },
    lastWorkingDate: { type: String, default: null },
    // First day no longer employed (last working day + 1).
    exitDate: { type: String, default: null },
    exitType: { type: String, enum: [...EXIT_TYPES, null], default: null },
    exitReason: { type: String, trim: true, maxlength: 1000, default: "" },
    history: { type: [lifecycleEventSchema], default: [] },
    // Earlier stints of someone who left and rejoined (oldest first).
    previousStints: { type: [previousStintSchema], default: [] },
  },
  { _id: false }
);

// Educational qualifications. qualification is the course or degree name.
// level, marksType, rollNumber and certificate come with the education
// section (shared/validation/employeeBackground.js); older entries have
// none of them. stream: Intermediate only; fromYear: Post Doctorate only
// (passingYear is then the to year).
const educationSchema = new mongoose.Schema(
  {
    level: { type: String, trim: true, default: "" },
    qualification: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    marksType: { type: String, enum: ["", "percentage", "cgpa"], default: "" },
    rollNumber: { type: String, trim: true, maxlength: 30, default: "" },
    // The certificate: one of this employee's documents.
    certificate: { type: mongoose.Schema.Types.ObjectId, default: null },
    institution: { type: String, trim: true, default: "" },
    boardOrUniversity: { type: String, trim: true, default: "" },
    specialization: { type: String, trim: true, default: "" },
    passingYear: {
      type: Number,
      min: 1950,
      max: 2100,
    },
    marks: { type: String, trim: true, default: "" },
    stream: { type: String, trim: true, default: "" },
    fromYear: { type: Number, min: 1950, max: 2100 },
  },
  { _id: true }
);

// Employee documents
const documentSchema = new mongoose.Schema(
  {
    documentType: {
      type: String,
      enum: [
        "Resume",
        "10th Certificate",
        "12th Certificate",
        "Diploma Certificate",
        "Degree Certificate",
        "Offer Letter",
        "Joining Letter",
        "Employment Agreement",
        // Identity and joining documents (the employee forms offer these).
        "PAN Card",
        "Aadhaar Card (Masked)",
        "Address Proof",
        "Passport",
        "Voter ID",
        "Cancelled Cheque",
        "Photograph",
        "Relieving Letter",
        "Payslip",
        // Linked from an education entry / a previous employer / a
        // certification.
        "Qualification Certificate",
        "Experience Letter",
        "Certification",
        "Other",
      ],
      default: "Other",
    },
    originalName: { type: String, required: true },
    filename: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

// Main employee schema
const employeeSchema = new mongoose.Schema(
  {
    // Basic employee information
    employeeId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },

    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },

    // Profile picture metadata
    profilePicture: {
      filename: { type: String, default: "" },
      originalName: { type: String, default: "" },
      mimeType: { type: String, default: "" },
    },

    // Personal information
    personal: {
      firstName: { type: String, trim: true, default: "" },
      middleName: { type: String, trim: true, default: "" },
      lastName: { type: String, trim: true, default: "" },
      dateOfBirth: { type: Date, default: null },
      // The person's own choice (Profile): leave their birthday out of the
      // Celebrations card and the calendar for everyone else.
      hideBirthday: { type: Boolean, default: false },
      gender: { type: String, default: "" },
      nationality: { type: String, default: "Indian" },
      bloodGroup: { type: String, default: "" },
      maritalStatus: { type: String, default: "" },
      fatherName: { type: String, trim: true, maxlength: 120, default: "" },

      // Only the last 4 digits of the Aadhaar number are kept
      // (utils/aadhaar.js). aadhaarNumber below held the full number
      // (encrypted) before this; it can no longer be written, is never
      // returned, and is cleared when an employee is saved or by
      // scripts/migrateAadhaarLast4.js.
      aadhaarLast4: {
        type: String,
        default: "",
        validate: { validator: (value) => value === "" || /^\d{4}$/.test(value), message: "Aadhaar: last 4 digits only." },
      },

      // Encrypted identity information
      panNumber: {
        type: String,
        select: false,
        default: "",
      },
      aadhaarNumber: {
        type: String,
        select: false,
        default: "",
        // Whatever is assigned, nothing is stored (old values are only
        // read, to derive the last 4 digits, until they're cleared).
        set: () => "",
      },
      voterIdNumber: {
        type: String,
        select: false,
        default: "",
      },
      passportNumber: {
        type: String,
        select: false,
        default: "",
      },
      // Encrypted, like the passport and voter ID numbers.
      drivingLicenceNumber: {
        type: String,
        select: false,
        default: "",
      },
    },

    // Contact information
    contact: {
      personalEmail: {
        type: String,
        lowercase: true,
        trim: true,
        default: "",
      },
      alternatePhone: { type: String, default: "" },
      currentAddress: {
        type: addressSchema,
        default: () => ({}),
      },
      permanentAddress: {
        type: addressSchema,
        default: () => ({}),
      },
    },

    phone: {
      type: String,
      match: /^[0-9+\-\s]{7,15}$/,
    },

    // Employment information
    department: {
      type: String,
      required: true,
      index: true,
      trim: true,
    },

    designation: {
      type: String,
      trim: true,
      default: "",
    },

    // The current stint's joining date (a rejoin sets it to the rejoining
    // date; EL credits and LOP count from it).
    joiningDate: {
      type: Date,
      required: true,
    },

    // The first joining date, set when the employee rejoins (null until
    // then: joiningDate is the only one).
    originalJoiningDate: {
      type: Date,
      default: null,
    },

    manager: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      default: null,
    },

    employmentStatus: {
      type: String,
      enum: ["active", "probation", "terminated", "inactive"],
      default: "active",
    },

    employmentType: {
      type: String,
      enum: [
        "Full-time",
        "Part-time",
        "Contract",
        "Intern",
        "Temporary",
      ],
      default: "Full-time",
    },

    workLocation: { type: String, default: "" },
        // Structured organization information
    company: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      default: null,
    },

    businessUnitId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "BusinessUnit",
      default: null,
    },

    departmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Department",
      default: null,
    },

    subDepartmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Department",
      default: null,
    },

    designationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Designation",
      default: null,
    },

    jobLevelId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "JobLevel",
      default: null,
    },

    locationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Location",
      default: null,
    },

    // Additional reporting relationships
    // manager remains the primary reporting manager.
    functionalManager: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      default: null,
    },

    projectManagers: {
      type: [
        {
          type: mongoose.Schema.Types.ObjectId,
          ref: "Employee",
        },
      ],
      default: [],
    },

    siteManager: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      default: null,
    },

    // Individual shift; overrides the location's and the company default
    // (attendance/services/shiftRules.js). Set from the Shifts page.
    shift: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Shift",
      default: null,
    },

    // Lifecycle stage, dates and HR actions. employmentStatus above stays
    // the coarse field other modules read.
    employment: {
      type: employmentSchema,
      default: () => ({}),
    },

    probationMonths: {
      type: Number,
      min: 0,
      max: 24,
      default: 0,
    },

    noticePeriodDays: {
      type: Number,
      min: 0,
      max: 180,
      default: null,
    },

    // Salary hidden by default
    salary: {
      type: Number,
      min: 0,
      default: null,
      select: false,
    },

    // Annual CTC in rupees, hidden like the salary.
    annualCtc: {
      type: Number,
      min: 0,
      default: null,
      select: false,
    },

    // Which fields were filled from documents and verified when the
    // employee was created, and HR's changes to them (field names and
    // sources only, no values).
    verification: {
      verified: { type: [{ _id: false, field: String, source: String }], default: [] },
      audit: {
        type: [{ _id: false, field: String, action: String, source: String, at: Date, by: { type: mongoose.Schema.Types.ObjectId, ref: "User" } }],
        default: [],
      },
      recordedAt: Date,
      recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    },

    // Education
    education: {
      type: [educationSchema],
      default: [],
    },

    // Bank information
    bank: {
      accountHolderName: {
        type: String,
        trim: true,
        default: "",
      },
      bankName: {
        type: String,
        trim: true,
        default: "",
      },
      branchName: {
        type: String,
        trim: true,
        default: "",
      },
      branchAddress: {
        type: String,
        trim: true,
        default: "",
      },

      // Encrypted bank account number
      accountNumber: {
        type: String,
        select: false,
        default: "",
      },

      ifscCode: {
        type: String,
        trim: true,
        uppercase: true,
        default: "",
      },

      accountType: { type: String, default: "" },
      micr: {
        type: String,
        default: "",
        validate: { validator: (value) => value === "" || /^\d{9}$/.test(value), message: "MICR must be 9 digits." },
      },
    },

    // Statutory registrations (Create employee, Bank & statutory).
    statutory: {
      pfApplicable: { type: Boolean, default: false },
      uan: { type: String, trim: true, default: "" },
      pfNumber: { type: String, trim: true, uppercase: true, default: "" },
      esicApplicable: { type: Boolean, default: false },
      esicNumber: { type: String, trim: true, default: "" },
    },

    // How attendance is recorded, and consent for biometric capture
    // (attendance machines). See employees/utils/attendanceSetup.js.
    attendance: {
      mode: { type: String, enum: ["web", "biometric", "web_and_biometric"], default: "web" },
      // Enrolment number on the attendance machine (set when enrolled).
      deviceUserId: { type: String, trim: true, maxlength: 32, default: "" },
      biometricConsent: {
        given: { type: Boolean, default: false },
        date: { type: String, default: null },
        method: { type: String, enum: ["signed_form", "digital", null], default: null },
        recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
        withdrawnAt: { type: String, default: null },
      },
    },

    // Social media profiles
    socialMedia: {
      facebook: { type: String, default: "" },
      linkedin: { type: String, default: "" },
      instagram: { type: String, default: "" },
      youtube: { type: String, default: "" },
    },

    // Emergency contact
    emergencyContact: {
      name: { type: String, default: "" },
      relationship: { type: String, default: "" },
      phone: { type: String, default: "" },
      alternatePhone: { type: String, default: "" },
    },

    // Emergency contacts (two), fresher or not, previous employers and
    // official references: JSON encrypted with EMPLOYEE_DATA_KEY
    // (services/employeeBackgroundService.js). Other people's personal
    // data: never selected unless asked for, never logged. Replaces
    // emergencyContact and previousEmployment above and below, which stay
    // readable for records saved before (cleared when this is saved).
    backgroundData: { type: String, select: false, default: "" },

    // Previous employment
    previousEmployment: {
      companyName: { type: String, default: "" },
      designation: { type: String, default: "" },
      experienceYears: {
        type: Number,
        min: 0,
        default: 0,
      },
    },

    // Uploaded documents
    documents: {
      type: [documentSchema],
      default: [],
    },
  },
  { timestamps: true }
);

// Indexes
employeeSchema.index({
  department: 1,
  employmentStatus: 1,
});

// Structured organization indexes
employeeSchema.index({
  company: 1,
  businessUnitId: 1,
  employmentStatus: 1,
});

employeeSchema.index({
  departmentId: 1,
  employmentStatus: 1,
});

employeeSchema.index({
  subDepartmentId: 1,
});

employeeSchema.index({
  designationId: 1,
});

employeeSchema.index({
  jobLevelId: 1,
});

employeeSchema.index({
  locationId: 1,
});

employeeSchema.index({
  functionalManager: 1,
});

employeeSchema.index({
  projectManagers: 1,
});

employeeSchema.index({
  siteManager: 1,
});

employeeSchema.index({
  "personal.firstName": 1,
  "personal.lastName": 1,
});

export default mongoose.model("Employee", employeeSchema);
