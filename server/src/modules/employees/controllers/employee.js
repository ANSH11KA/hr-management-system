

import mongoose from "mongoose";
import fs from "fs";
import path from "path";
import { assertCanDeactivateUser } from "../../users/services/userAccessService.js";

import User from "../../../modules/users/models/User.js";
import Employee from "../../../modules/employees/models/Employee.js";

import { wrap } from "../../../shared/utils/wrap.js";
import { checkCreateFields, cleanVerification } from "../utils/employeeFieldCheck.js";

import {
  validateManager,
  belongsToManager,
  getManagerHierarchy,
  listManagerOptions,
  safeEmployeePopulate,
} from "../services/employeeService.js";
import { createEmployeeWithAccount } from "../services/onboarding.js";
import EmployeeDraft from "../models/EmployeeDraft.js";
import {
  firstError,
  validateAttendanceSetup,
  validateIdentity,
  validateMicr,
  validateStatutory,
} from "../utils/onboardingRules.js";
import { createInvite, unusablePasswordHash } from "../../users/services/inviteService.js";
import { applyLifecycleAction, getLifecycle } from "../services/lifecycleService.js";
import { getEmployeeHistoryFor } from "../services/employeeHistoryService.js";
import { getEmployeeClearance, setClearanceItem, startEmployeeClearance } from "../services/exitClearanceService.js";
import { lockedFieldChanges, lockedFieldsMessage } from "../utils/employeeOrgLock.js";
import { correctEmployeeAssignment } from "../../organization/services/employeeTransferService.js";
import { initialEmployment } from "../services/lifecycleRules.js";
import { todayStr } from "../../../shared/utils/time.js";
import { scopeLevel } from "../services/teamScope.js";

// Who may see which employee records, from permissions (not role names):
// organisation with employee.update (HR by default), team with
// employee.read and an employee profile (managers: direct and indirect
// reports), otherwise one's own record. Private fields (PAN, Aadhaar,
// bank, salary) only at organisation level.
const employeeScopeLevel = (req) => scopeLevel(req.permissions || [], { org: "employee.update", team: "employee.read" });

const canSeeEmployee = async (req, target) => {
  if (employeeScopeLevel(req) === "org") return true;
  if (!req.employee) return false;
  if (String(target._id) === String(req.employee._id)) return true;
  return employeeScopeLevel(req) === "team" && belongsToManager(target, req.employee._id);
};

import {
  isStr,
  cleanText,
  parseObject,
  parseArray,
  normalizePersonal,
  normalizeBank,
  normalizePersonalPatch,
  normalizeBankPatch,
  makeEmployeeName,
} from "../utils/employeeUtils.js";

import {
  decrypt,
  prepareSensitiveFields,
  decryptPrivateFields,
  decryptEmployeeSubdocuments,
  storedAadhaarLast4,
} from "../utils/employeeEncryption.js";

import {
  validateProfile,
  validatePhone,
  validateJoiningDate,
} from "../utils/employeeValidation.js";

import {
  validateEmployeeOrganization,
} from "../../organization/utils/organizationValidation.js";

import {
  PRIVATE_UPLOAD_DIR,
  getUploadedFile,
  getUploadedDocuments,
  cleanupUploadedFiles,
  removePrivateFile,
  uploadedFileMetadata,
  uploadedDocumentMetadata,
  rejectWithCleanup,
} from "../utils/employeeFileUtils.js";
import { logger } from "../../../shared/utils/logger.js";
import { checkBackground, normaliseBackground } from "../../../shared/validation/employeeBackground.js";
import { DOCUMENT_TYPE_FOR, storedFrom } from "../services/employeeBackgroundService.js";



// --------------------------------------------------
// CONSTANTS AND PRIVATE UPLOAD DIRECTORY
// --------------------------------------------------

const ACTIVE_STATUSES = ["active", "probation"];

const EMPLOYMENT_STATUSES = [
  "active",
  "probation",
  "terminated",
  "inactive",
];

const USER_ROLES = ["hr", "manager", "employee"];

// --------------------------------------------------
// CREATE EMPLOYEE / MANAGER
// --------------------------------------------------

export const createEmployee = wrap(async (req, res) => {
  const body = req.body || {};

  const personal = normalizePersonal(
    parseObject(body.personal)
  );

  const contact = parseObject(body.contact);
  const bank = normalizeBank(
    parseObject(body.bank)
  );

  const socialMedia = parseObject(
    body.socialMedia
  );

  const emergencyContact = parseObject(
    body.emergencyContact
  );

  const previousEmployment = parseObject(
    body.previousEmployment
  );

  // Education, emergency contacts, previous employment and references
  // (shared/validation/employeeBackground.js). The Create employee form
  // always sends them; older callers without the block keep the old
  // fields.
  const backgroundInput = body.background !== undefined ? parseObject(body.background) : null;
  const education = backgroundInput ? [] : parseArray(body.education);
  const statutoryInput = parseObject(body.statutory);
  const attendanceInput = parseObject(body.attendance);

  const {
    email,
    role,
    draftId,
    employeeId,
    phone,
    department,
    designation,
    joiningDate,
    manager,
    employmentType,
    workLocation,
    probationMonths,
    salary,
    noticePeriodDays,
    annualCtc,
  } = body;

  // No password: the employee sets one from an invite link (returned
  // below, and regenerated with POST /employees/:id/invite).
  if (body.password !== undefined) {
    return rejectWithCleanup(
      req,
      res,
      400,
      "Passwords aren't set by HR. The employee sets one from the invite link."
    );
  }

  // Employee.salary is retired: salaries are salary assignments (Day 6).
  // The offered annual CTC may still be recorded, by someone with
  // salary.manage; it becomes a salary only when an assignment is made.
  if (salary !== undefined && salary !== "" && salary !== null) {
    return rejectWithCleanup(req, res, 400, "Salary is set with a salary assignment (Payroll > Salaries), not here.");
  }
  if (annualCtc !== undefined && annualCtc !== "" && annualCtc !== null && !req.permissions?.includes("salary.manage")) {
    return rejectWithCleanup(req, res, 403, "Only someone with salary.manage can record the annual CTC.");
  }

  if (
    !isStr(email) ||
    !email.trim() ||
    !isStr(employeeId) ||
    !employeeId.trim() ||
    !isStr(department) ||
    !department.trim() ||
    !joiningDate
  ) {
    return rejectWithCleanup(
      req,
      res,
      400,
      "Name, email, employee ID, department and joining date are required."
    );
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return rejectWithCleanup(
      req,
      res,
      400,
      "Invalid email address."
    );
  }

  const name = makeEmployeeName(personal);

  if (!name) {
    return rejectWithCleanup(
      req,
      res,
      400,
      "Employee first name and last name are required."
    );
  }

  const profileError = validateProfile(
    personal,
    bank,
    education
  );

  if (profileError) {
    return rejectWithCleanup(
      req,
      res,
      400,
      profileError
    );
  }

  // Identity (Aadhaar last 4 only, individual PAN), MICR, statutory and
  // attendance (utils/onboardingRules.js).
  const identity = validateIdentity(personal);
  const micr = validateMicr(bank);
  const statutory = validateStatutory(statutoryInput);
  const attendance = validateAttendanceSetup(attendanceInput, {
    today: todayStr(),
    userId: req.user._id,
  });
  const onboardingErrors = {
    ...identity.errors,
    ...micr.errors,
    ...statutory.errors,
    ...attendance.errors,
  };

  // Every value, with the form's rules (shared/validation/fieldRules.js).
  Object.assign(
    onboardingErrors,
    checkCreateFields(
      { ...body, personal, education, bank, statutory: statutoryInput, contact, emergencyContact },
      { today: todayStr() }
    )
  );

  // Files linked from entries: documentLinks[i] is "" or
  // "education.<n>.certificate" / "employmentHistory.<n>.experienceLetter"
  // for documents[i]; each gets its id now so the entry can point at it.
  const documentFilesForLinks = getUploadedDocuments(req.files);
  const documentLinks = parseArray(body.documentLinks);
  const documentIds = documentFilesForLinks.map(() => new mongoose.Types.ObjectId());
  const linkedType = {};
  if (backgroundInput) {
    documentLinks.forEach((link, index) => {
      const m = /^(education|employmentHistory)\.(\d{1,2})\.(certificate|experienceLetter)$/.exec(String(link || ""));
      if (!m || !documentIds[index]) return;
      const [, list, n, key] = m;
      if ((list === "education") !== (key === "certificate")) return;
      const entries = Array.isArray(backgroundInput[list]) ? backgroundInput[list] : [];
      if (!entries[Number(n)]) return;
      entries[Number(n)] = { ...entries[Number(n)], [key]: String(documentIds[index]) };
      backgroundInput[list] = entries;
      linkedType[index] = DOCUMENT_TYPE_FOR[key];
    });
    const backgroundErrors = checkBackground(backgroundInput, { today: todayStr(), dob: String(personal.dateOfBirth || "").slice(0, 10), ownPhone: String(phone || "") });
    for (const [path, message] of Object.entries(backgroundErrors)) onboardingErrors[`background.${path}`] = message;
  }
  const background = backgroundInput ? normaliseBackground(backgroundInput) : null;

  if (Object.keys(onboardingErrors).length) {
    await cleanupUploadedFiles(req.files);
    return res.status(400).json({
      message: firstError(onboardingErrors),
      errors: onboardingErrors,
    });
  }

  Object.assign(personal, identity.values);
  bank.micr = micr.values.micr;

  if (!validateJoiningDate(joiningDate)) {
    return rejectWithCleanup(
      req,
      res,
      400,
      "Invalid joining date."
    );
  }

  if (!validatePhone(phone)) {
    return rejectWithCleanup(
      req,
      res,
      400,
      "Invalid phone number."
    );
  }

  if (
    salary !== "" &&
    salary != null &&
    (
      !Number.isFinite(Number(salary)) ||
      Number(salary) < 0
    )
  ) {
    return rejectWithCleanup(
      req,
      res,
      400,
      "Invalid salary."
    );
  }

  if (probationMonths !== "" &&
      probationMonths != null &&
      (
        !Number.isInteger(Number(probationMonths)) ||
        Number(probationMonths) < 0
      )
  ) {
    return rejectWithCleanup(
      req,
      res,
      400,
      "Invalid probation duration."
    );
  }

  if (manager) {
    const managerError = await validateManager(
      null,
      manager
    );

    if (managerError) {
      return rejectWithCleanup(
        req,
        res,
        400,
        managerError
      );
    }
  }

  const organizationValidation =
    await validateEmployeeOrganization(body);

  if (organizationValidation.error) {
    return rejectWithCleanup(
      req,
      res,
      400,
      organizationValidation.error
    );
  }

  const organization = organizationValidation.values;

  const accountRole =
    USER_ROLES.includes(role) && role !== "hr"
      ? role
      : "employee";

  const encrypted = prepareSensitiveFields(
    personal,
    bank
  );

  const profileFile = getUploadedFile(
    req.files,
    "profilePicture"
  );

  const documentFiles = getUploadedDocuments(
    req.files
  );

  const documentTypes = parseArray(
    body.documentTypes
  );

  const invite = createInvite();

  try {
    // User and Employee in one transaction (services/onboarding.js).
    const { employee } = await createEmployeeWithAccount({
      userData: {
        name,
        email: email.trim().toLowerCase(),
        role: accountRole,
        passwordHash: await unusablePasswordHash(),
        mustSetPassword: true,
        inviteTokenHash: invite.tokenHash,
        inviteExpiresAt: invite.expiresAt,
      },

      employeeData: {
        employeeId: employeeId.trim(),

        // Legacy organization fields (preserved)
        phone: cleanText(phone) || undefined,
        department: department.trim(),
        designation: cleanText(designation),
        joiningDate: new Date(joiningDate),
        manager: manager || null,

        // Structured organization references
        company: organization.company,
        businessUnitId: organization.businessUnitId,
        departmentId: organization.departmentId,
        subDepartmentId: organization.subDepartmentId,
        designationId: organization.designationId,
        jobLevelId: organization.jobLevelId,
        locationId: organization.locationId,

        // Additional reporting relationships
        functionalManager: organization.functionalManager,
        projectManagers: organization.projectManagers,
        siteManager: organization.siteManager,

        personal: encrypted.personal,
        contact,
        bank: encrypted.bank,
        socialMedia,
        ...(background ? storedFrom(background) : { education, emergencyContact, previousEmployment }),
        statutory: statutory.values,
        attendance: attendance.values,

        employmentType:
          employmentType || "Full-time",

        workLocation: cleanText(workLocation),

        probationMonths:
          Number(probationMonths) || 0,

        // Probation when probationMonths > 0, else confirmed from joining.
        ...initialEmployment({
          joiningDate: todayStr(new Date(joiningDate)),
          probationMonths,
        }),

        noticePeriodDays:
          noticePeriodDays === "" || noticePeriodDays == null
            ? null
            : Number(noticePeriodDays),

        annualCtc:
          annualCtc === "" || annualCtc == null
            ? null
            : Number(annualCtc),

        verification: cleanVerification(
          parseObject(body.verification),
          { by: req.user._id }
        ),

        profilePicture: profileFile
          ? uploadedFileMetadata(profileFile)
          : undefined,

        documents: documentFiles.map(
          (file, index) => ({
            _id: documentIds[index],
            ...uploadedDocumentMetadata(
              file,
              linkedType[index] || documentTypes[index]
            ),
          })
        ),
      },
    });

    await safeEmployeePopulate(employee);

    // The draft this came from is no longer needed.
    if (draftId && mongoose.isValidObjectId(draftId)) {
      await EmployeeDraft.deleteOne({ _id: draftId }).catch((error) =>
        logger.error("Could not delete the employee draft", { error: error })
      );
    }

    return res.status(201).json({
      message: "Employee created. Share the invite link so they can set a password.",
      employee: decryptPrivateFields(employee),
      // Shown once; only its hash is stored.
      invite: { token: invite.token, expiresAt: invite.expiresAt },
    });
  } catch (error) {
    // Nothing was written; only the uploaded files need removing.
    await cleanupUploadedFiles(req.files);

    throw error;
  }
});

// --------------------------------------------------
// LIST EMPLOYEES
// --------------------------------------------------

export const listEmployees = wrap(async (req, res) => {
  const { search, department, status } = req.query;

  const page = Math.max(
    parseInt(req.query.page, 10) || 1,
    1
  );

  const limit = Math.min(
    Math.max(
      parseInt(req.query.limit, 10) || 10,
      1
    ),
    50
  );

  const filter = {};

  if (department) {
    filter.department = department;
  }

  if (status) {
    if (!EMPLOYMENT_STATUSES.includes(status)) {
      return res.status(400).json({
        message: "Invalid employment status.",
      });
    }

    filter.employmentStatus = status;
  }

  if (search) {
    const escaped = String(search).replace(
      /[.*+?^${}()|[\]\\]/g,
      "\\$&"
    );

    const regex = new RegExp(escaped, "i");

    const users = await User.find({
      $or: [
        { name: regex },
        { email: regex },
      ],
    }).select("_id");

    filter.$or = [
      { employeeId: regex },
      {
        user: {
          $in: users.map(user => user._id),
        },
      },
    ];
  }

  // Organisation scope lists everyone; team scope (employee.read, managers
  // by default) lists direct and indirect reports.
  const orgScope = employeeScopeLevel(req) === "org";
  if (!orgScope) {
    if (!req.employee) {
      return res.status(403).json({
        message: "Manager profile not found.",
      });
    }

    filter._id = {
      $in: await getManagerHierarchy(
        req.employee._id
      ),
    };
  }

  let employeeQuery = Employee.find(filter).select(
    "-personal.panNumber " +
    "-personal.aadhaarNumber " +
    "-personal.voterIdNumber " +
    "-personal.passportNumber " +
    "-personal.drivingLicenceNumber " +
    "-bank.accountNumber" +
    // Education, emergency contacts and previous employment: HR only in
    // lists (managers' lists are of their reports).
    (employeeScopeLevel(req) === "org" ? "" : " -education -emergencyContact -previousEmployment")
  );

  // Salary data is never in employee lists (Payroll > Salaries has it).

  const [items, total] = await Promise.all([
    employeeQuery
      .populate("user", "name email role isActive mustSetPassword inviteExpiresAt")
      .populate("manager", "employeeId")
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),

    Employee.countDocuments(filter),
  ]);

  return res.json({
    items,
    total,
    page,
    pages: Math.ceil(total / limit),
  });
});

// --------------------------------------------------
// GET SINGLE EMPLOYEE
// --------------------------------------------------

export const getEmployee = wrap(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({
      message: "Invalid employee ID.",
    });
  }

  let query = Employee.findById(req.params.id);
  const orgScope = employeeScopeLevel(req) === "org";

  if (orgScope) {
    query = query.select(
      "+personal.panNumber " +
      "+personal.aadhaarNumber " +
      "+personal.voterIdNumber " +
      "+personal.passportNumber " +
      "+personal.drivingLicenceNumber " +
      "+bank.accountNumber"
    );
  }

  const employee = await safeEmployeePopulate(query);

  if (!employee) {
    return res.status(404).json({
      message: "Employee not found.",
    });
  }

  if (!orgScope) {
    if (!(await canSeeEmployee(req, employee))) {
      return res.status(403).json({
        message: "You cannot access this employee profile.",
      });
    }

    // Education, emergency contacts and previous employment: HR and the
    // employee only, never a manager.
    const view = decryptEmployeeSubdocuments(employee);
    const isSelf = req.employee && String(employee._id) === String(req.employee._id);
    return res.json(isSelf ? view : withoutBackground(view));
  }

  return res.json(
    decryptPrivateFields(employee)
  );
});

// A record without the sections only HR and the employee may see.
export const withoutBackground = (view) => {
  const plain = view && typeof view.toObject === "function" ? view.toObject() : { ...view };
  delete plain.education;
  delete plain.educationNotApplicable;
  delete plain.emergencyContact;
  delete plain.previousEmployment;
  delete plain.backgroundData;
  return plain;
};

// --------------------------------------------------
// UPDATE EMPLOYEE
// --------------------------------------------------

export const updateEmployee = wrap(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return rejectWithCleanup(
      req,
      res,
      400,
      "Invalid employee ID."
    );
  }

  const employee = await Employee.findById(
    req.params.id
  ).select(
    "+personal.panNumber " +
    "+personal.aadhaarNumber " +
    "+personal.voterIdNumber " +
    "+personal.passportNumber " +
    "+personal.drivingLicenceNumber " +
    "+bank.accountNumber"
  );

  if (!employee) {
    return rejectWithCleanup(
      req,
      res,
      404,
      "Employee not found."
    );
  }

  const body = req.body || {};

  // Organization fields and reporting lines change through a transfer,
  // promotion or correction, never here (utils/employeeOrgLock.js).
  const lockedChanges = lockedFieldChanges(body, employee);
  if (lockedChanges.length) {
    return rejectWithCleanup(req, res, 400, lockedFieldsMessage(lockedChanges));
  }

  const currentPersonal = employee.personal?.toObject
    ? employee.personal.toObject()
    : { ...(employee.personal || {}) };

  const currentBank = employee.bank?.toObject
    ? employee.bank.toObject()
    : { ...(employee.bank || {}) };

  // Decrypt existing values before merging.
  currentPersonal.panNumber = decrypt(
    currentPersonal.panNumber
  );

  // Aadhaar: only the last 4 digits. A record from before aadhaarLast4
  // gets it from the old full number, which this save then clears.
  currentPersonal.aadhaarLast4 = storedAadhaarLast4(currentPersonal);
  delete currentPersonal.aadhaarNumber;

  currentPersonal.voterIdNumber = decrypt(
    currentPersonal.voterIdNumber
  );

  currentPersonal.passportNumber = decrypt(
    currentPersonal.passportNumber
  );

  currentBank.accountNumber = decrypt(
    currentBank.accountNumber
  );

  const incomingPersonal =
    body.personal !== undefined
      ? normalizePersonalPatch(
          parseObject(body.personal)
        )
      : {};

  const incomingBank =
    body.bank !== undefined
      ? normalizeBankPatch(
          parseObject(body.bank)
        )
      : {};

  const mergedPersonal = {
    ...currentPersonal,
    ...incomingPersonal,
  };

  const mergedBank = {
    ...currentBank,
    ...incomingBank,
  };

  const education =
    body.education !== undefined
      ? parseArray(body.education)
      : employee.education || [];

  // Validate the complete profile whenever
  // personal, bank or education data changes.
  if (
    body.personal !== undefined ||
    body.bank !== undefined ||
    body.education !== undefined
  ) {
    const profileError = validateProfile(
      mergedPersonal,
      mergedBank,
      education
    );

    if (profileError) {
      return rejectWithCleanup(
        req,
        res,
        400,
        profileError
      );
    }

    const encrypted = prepareSensitiveFields(
      mergedPersonal,
      mergedBank
    );

    employee.personal = encrypted.personal;
    employee.bank = encrypted.bank;
  }

  if (body.contact !== undefined) {
    employee.contact = parseObject(
      body.contact
    );
  }

  if (body.socialMedia !== undefined) {
    employee.socialMedia = parseObject(
      body.socialMedia
    );
  }

  if (body.education !== undefined) {
    employee.education = education;
  }

  if (body.emergencyContact !== undefined) {
    employee.emergencyContact = parseObject(
      body.emergencyContact
    );
  }

  if (body.previousEmployment !== undefined) {
    employee.previousEmployment = parseObject(
      body.previousEmployment
    );
  }

  // ------------------------------------------------
  // BASIC EMPLOYEE INFORMATION
  // ------------------------------------------------

  // Not here: company, business unit, location, department, designation,
  // job level, the managers and employmentStatus (see lockedFieldChanges
  // above).
  const allowed = [
    "phone",
    "joiningDate",
    "employeeId",
    "employmentType",
    "workLocation",
    "probationMonths",
  ];

  const sent = (value) => value !== undefined && value !== "" && value !== null;
  if (sent(body.salary) || sent(body.annualCtc)) {
    return rejectWithCleanup(req, res, 400, "Salary and CTC are set with a salary assignment (Payroll > Salaries), not here.");
  }

  for (const key of allowed) {
    if (body[key] === undefined) continue;

    if (key === "probationMonths") {
      employee.probationMonths =
        Number(body.probationMonths);
    } else {
      employee[key] = body[key];
    }
  }

    // ------------------------------------------------
  // ORGANIZATION VALIDATION
  // ------------------------------------------------

  const organizationValidation =
    await validateEmployeeOrganization(
      {
        // Locked: always the current values.
        company: employee.company,
        businessUnitId: employee.businessUnitId,
        departmentId: employee.departmentId,
        subDepartmentId: employee.subDepartmentId,
        designationId: employee.designationId,
        jobLevelId: employee.jobLevelId,
        locationId: employee.locationId,

        functionalManager: employee.functionalManager,
        projectManagers: employee.projectManagers,
        siteManager: employee.siteManager,
      },
      employee._id
    );

  if (organizationValidation.error) {
    return rejectWithCleanup(
      req,
      res,
      400,
      organizationValidation.error
    );
  }

  Object.assign(
    employee,
    organizationValidation.values
  );

  // ------------------------------------------------
  // VALIDATION
  // ------------------------------------------------

  if (!validatePhone(employee.phone)) {
    return rejectWithCleanup(
      req,
      res,
      400,
      "Invalid phone number."
    );
  }

  if (
    employee.joiningDate &&
    !validateJoiningDate(employee.joiningDate)
  ) {
    return rejectWithCleanup(
      req,
      res,
      400,
      "Invalid joining date."
    );
  }

  if (
    !EMPLOYMENT_STATUSES.includes(
      employee.employmentStatus
    )
  ) {
    return rejectWithCleanup(
      req,
      res,
      400,
      "Invalid employment status."
    );
  }

  if (
    employee.salary !== null &&
    employee.salary !== undefined &&
    (
      !Number.isFinite(Number(employee.salary)) ||
      Number(employee.salary) < 0
    )
  ) {
    return rejectWithCleanup(
      req,
      res,
      400,
      "Invalid salary."
    );
  }

  if (
    !Number.isInteger(employee.probationMonths) ||
    employee.probationMonths < 0
  ) {
    return rejectWithCleanup(
      req,
      res,
      400,
      "Invalid probation duration."
    );
  }

  if (
    !ACTIVE_STATUSES.includes(
      employee.employmentStatus
    ) &&
    req.employee &&
    String(req.employee._id) === String(employee._id)
  ) {
    return rejectWithCleanup(
      req,
      res,
      400,
      "You cannot deactivate your own account."
    );
  }

  // ------------------------------------------------
  // FILE UPLOADS
  // ------------------------------------------------

  const profileFile = getUploadedFile(
    req.files,
    "profilePicture"
  );

  const documentFiles = getUploadedDocuments(
    req.files
  );

  const documentTypes = parseArray(
    body.documentTypes
  );

  const oldProfileFilename =
    employee.profilePicture?.filename;

  if (profileFile) {
    employee.profilePicture =
      uploadedFileMetadata(profileFile);
  }

  for (
    let index = 0;
    index < documentFiles.length;
    index++
  ) {
    employee.documents.push(
      uploadedDocumentMetadata(
        documentFiles[index],
        documentTypes[index]
      )
    );
  }

  // ------------------------------------------------
  // SAVE EMPLOYEE
  // ------------------------------------------------

  try {
    await employee.save();
  } catch (error) {
    await cleanupUploadedFiles(req.files);
    throw error;
  }

  // The login's name follows the personal details. Its active flag is
  // left alone: status changes only through the lifecycle, which sets it.
  if (body.personal !== undefined) {
    await User.findByIdAndUpdate(employee.user, { name: makeEmployeeName(mergedPersonal) });
  }

  await safeEmployeePopulate(employee);

  // Remove old profile picture only after
  // the new picture has been successfully saved.
  if (
    profileFile &&
    oldProfileFilename &&
    oldProfileFilename !== profileFile.filename
  ) {
    await removePrivateFile(
      oldProfileFilename
    );
  }

  return res.json({
    message: "Employee updated successfully.",
    employee: decryptPrivateFields(employee),
  });
});

// --------------------------------------------------
// DEACTIVATE EMPLOYEE
// --------------------------------------------------

export const deactivateEmployee = wrap(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({
      message: "Invalid employee ID.",
    });
  }

  const employee = await Employee.findById(
    req.params.id
  );

  if (!employee) {
    return res.status(404).json({
      message: "Employee not found.",
    });
  }

  if (
    String(employee.user) ===
    String(req.user._id)
  ) {
    return res.status(400).json({
      message: "You cannot deactivate your own account.",
    });
  }

  // The last user able to manage roles can't be switched off.
  await assertCanDeactivateUser(employee.user);

  employee.employmentStatus = "inactive";

  await employee.save();

  await User.findByIdAndUpdate(
    employee.user,
    {
      isActive: false,
    }
  );

  return res.json({
    message: "Employee deactivated successfully.",
  });
});

// --------------------------------------------------
// EMPLOYMENT LIFECYCLE (HR)
// --------------------------------------------------

export const lifecycle = wrap(async (req, res) => {
  res.json(await getLifecycle(req.params.id));
});

export const lifecycleAction = wrap(async (req, res) => {
  res.json(await applyLifecycleAction(req.params.id, req.body, req.user));
});

// Exit clearance: GET, POST (HR starts one), PATCH an item. HR, or the
// reporting manager for the handover item.
export const clearance = wrap(async (req, res) => {
  res.json(await getEmployeeClearance(req.params.id, req.user, req.employee));
});

export const startClearance = wrap(async (req, res) => {
  res.status(201).json(await startEmployeeClearance(req.params.id, req.user, req.employee));
});

export const setClearanceItemStatus = wrap(async (req, res) => {
  res.json(await setClearanceItem(req.params.id, req.params.key, req.body, req.user, req.employee));
});

// GET /employees/:id/history: transfers, promotions, corrections and
// lifecycle actions, newest first. HR: anyone's; employees: their own;
// managers: their direct and indirect reports'.
export const history = wrap(async (req, res) => {
  res.json(
    await getEmployeeHistoryFor(req.params.id, {
      isHr: employeeScopeLevel(req) === "org",
      employeeId: req.employee?._id || null,
      // Reports only with team scope (employee.read) and a profile.
      isReport: (target) => (employeeScopeLevel(req) === "team" && req.employee ? belongsToManager(target, req.employee._id) : false),
    })
  );
});

// POST /employees/:id/corrections { to, reason }: "Correct a mistake" (HR).
export const correct = wrap(async (req, res) => {
  const correction = await correctEmployeeAssignment({
    employeeId: req.params.id,
    to: req.body?.to,
    reason: req.body?.reason,
    correctedBy: req.user._id,
  });
  res.status(201).json({ message: "Record corrected.", correction });
});

// --------------------------------------------------
// GET EMPLOYEE PROFILE PICTURE
// --------------------------------------------------

export const getEmployeeProfilePicture = wrap(
  async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        message: "Invalid employee ID.",
      });
    }

    const employee = await Employee.findById(
      req.params.id
    );

    if (!employee) {
      return res.status(404).json({
        message: "Employee not found.",
      });
    }

    if (!(await canSeeEmployee(req, employee))) {
      return res.status(403).json({
        message: "You cannot access this profile picture.",
      });
    }

    const filename =
      employee.profilePicture?.filename;

    if (!filename) {
      return res.status(404).json({
        message: "Profile picture not found.",
      });
    }

    const safeFilename = path.basename(filename);

    const filePath = path.resolve(
      PRIVATE_UPLOAD_DIR,
      safeFilename
    );

    if (
      !filePath.startsWith(
        PRIVATE_UPLOAD_DIR + path.sep
      )
    ) {
      return res.status(400).json({
        message: "Invalid file path.",
      });
    }

    try {
      await fs.promises.access(
        filePath,
        fs.constants.R_OK
      );
    } catch {
      return res.status(404).json({
        message: "Profile picture file not found.",
      });
    }

    res.setHeader(
      "Content-Type",
      employee.profilePicture.mimeType ||
        "application/octet-stream"
    );

    res.setHeader(
      "Cache-Control",
      "private, no-store"
    );

    return res.sendFile(filePath);
  }
);

// --------------------------------------------------
// DOWNLOAD EMPLOYEE DOCUMENT - ADMIN ONLY
// --------------------------------------------------

export const downloadEmployeeDocument = wrap(
  async (req, res) => {
    const { id, documentId } = req.params;

    if (
      !mongoose.isValidObjectId(id) ||
      !mongoose.isValidObjectId(documentId)
    ) {
      return res.status(400).json({
        message: "Invalid employee or document ID.",
      });
    }

    const employee = await Employee.findById(id);

    if (!employee) {
      return res.status(404).json({
        message: "Employee not found.",
      });
    }

    // The document holder's own, their managers' (team scope) or HR's.
    if (!(await canSeeEmployee(req, employee))) {
      return res.status(403).json({
        message: "You cannot access this document.",
      });
    }

    const document = employee.documents.id(
      documentId
    );

    if (!document) {
      return res.status(404).json({
        message: "Document not found.",
      });
    }

    const safeFilename = path.basename(
      document.filename
    );

    const filePath = path.resolve(
      PRIVATE_UPLOAD_DIR,
      safeFilename
    );

    if (
      !filePath.startsWith(
        PRIVATE_UPLOAD_DIR + path.sep
      )
    ) {
      return res.status(400).json({
        message: "Invalid file path.",
      });
    }

    try {
      await fs.promises.access(
        filePath,
        fs.constants.R_OK
      );
    } catch {
      return res.status(404).json({
        message: "Document file not found.",
      });
    }

    res.setHeader(
      "Content-Type",
      document.mimeType ||
        "application/octet-stream"
    );

    res.setHeader(
      "Cache-Control",
      "private, no-store"
    );

    return res.download(
      filePath,
      path.basename(document.originalName)
    );
  }
);

// --------------------------------------------------
// INVITE LINK (set password)
// POST /employees/:id/invite: a new single-use link; the old one stops
// working. Only while the employee hasn't set a password yet.
// --------------------------------------------------

export const regenerateInvite = wrap(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    return res.status(400).json({ message: "Invalid employee ID." });
  }

  const employee = await Employee.findById(id).select("user").lean();
  if (!employee?.user) {
    return res.status(404).json({ message: "Employee not found." });
  }

  const invite = createInvite();
  const user = await User.findOneAndUpdate(
    { _id: employee.user, mustSetPassword: true, isActive: { $ne: false } },
    { $set: { inviteTokenHash: invite.tokenHash, inviteExpiresAt: invite.expiresAt } },
    { returnDocument: "after" }
  ).lean();

  if (!user) {
    return res.status(409).json({
      message: "This employee has already set a password (or the account is deactivated).",
    });
  }

  return res.json({
    message: "New invite link created. The previous link no longer works.",
    invite: { token: invite.token, expiresAt: invite.expiresAt },
  });
});

// GET /employees/manager-options: who may be chosen as a reporting manager
// (active, with an active login and a team-level permission).
export const managerOptions = wrap(async (req, res) => {
  res.json({ items: await listManagerOptions() });
});
