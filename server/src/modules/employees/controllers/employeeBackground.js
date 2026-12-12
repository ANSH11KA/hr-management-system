// Education, certifications, the resume, emergency contacts, previous
// employment and references (services/employeeBackgroundService.js). HR
// and the employee only.
import { wrap } from "../../../shared/utils/wrap.js";
import { scopeLevel } from "../services/teamScope.js";
import { addBackgroundDocument, getBackground, ownResumeFile, removeResume, replaceResume, saveBackground, saveOwnContacts } from "../services/employeeBackgroundService.js";
import { sendStoredFile } from "../../../shared/storage/fileStore.js";
import { cleanupUploadedFiles, getUploadedDocuments, uploadedDocumentMetadata } from "../utils/employeeFileUtils.js";

// Organisation level = employee.update (HR by default), as for the record.
const orgScope = (req) => scopeLevel(req.permissions || [], { org: "employee.update", team: "employee.read" }) === "org";

// GET /employees/:id/background (HR, or the employee)
export const get = wrap(async (req, res) => {
  res.json(await getBackground(req.params.id, { orgScope: orgScope(req), viewerEmployeeId: req.employee?._id }));
});

// GET /employees/me/background
export const getMine = wrap(async (req, res) => {
  res.json(await getBackground(req.employee._id, { orgScope: false, viewerEmployeeId: req.employee._id }));
});

// PUT /employees/:id/background (employee.update)
export const save = wrap(async (req, res) => {
  const out = await saveBackground(req.params.id, req.body, req.user);
  res.json({ message: "Education, contacts and experience saved.", ...out });
});

// PUT /employees/me/emergency-contacts (the employee)
export const saveMyContacts = wrap(async (req, res) => {
  const out = await saveOwnContacts(req.employee._id, req.body, req.user);
  res.json({ message: "Emergency contacts saved. HR has been told.", ...out });
});

// POST /employees/:id/background/documents (employee.update): one file,
// kind "certificate", "certification" or "experienceLetter".
export const addDocument = wrap(async (req, res) => {
  const files = getUploadedDocuments(req.files);
  try {
    if (files.length !== 1 || req.files?.profilePicture?.length) {
      const error = new Error("Send one file.");
      error.statusCode = 400;
      throw error;
    }
    const out = await addBackgroundDocument(req.params.id, { file: files[0], kind: req.body?.kind }, uploadedDocumentMetadata);
    res.status(201).json({ message: "File uploaded. Save to link it.", ...out });
  } catch (error) {
    await cleanupUploadedFiles(req.files);
    throw error;
  }
});

// One uploaded file in "documents" and nothing else, or a 400 (the files
// sent are removed).
const oneDocument = async (req) => {
  const files = getUploadedDocuments(req.files);
  if (files.length !== 1 || req.files?.profilePicture?.length) {
    await cleanupUploadedFiles(req.files);
    throw Object.assign(new Error("Send one file."), { statusCode: 400 });
  }
  return files[0];
};

const withCleanup = async (req, run) => {
  try {
    return await run();
  } catch (error) {
    await cleanupUploadedFiles(req.files);
    throw error;
  }
};

// PUT /employees/:id/resume (employee.update): replaces the resume.
export const putResume = wrap(async (req, res) => {
  const file = await oneDocument(req);
  const out = await withCleanup(req, () => replaceResume(req.params.id, file, uploadedDocumentMetadata, req.user));
  res.json({ message: "Resume saved. Only this one is kept.", ...out });
});

// DELETE /employees/:id/resume (employee.update)
export const deleteResume = wrap(async (req, res) => {
  res.json({ message: "Resume removed.", ...(await removeResume(req.params.id, req.user)) });
});

// PUT /employees/me/resume: the employee replaces their own; HR is told.
export const putMyResume = wrap(async (req, res) => {
  const file = await oneDocument(req);
  const out = await withCleanup(req, () => replaceResume(req.employee._id, file, uploadedDocumentMetadata, req.user, { self: true }));
  res.json({ message: "Resume saved. HR has been told.", ...out });
});

// DELETE /employees/me/resume
export const deleteMyResume = wrap(async (req, res) => {
  res.json({ message: "Resume removed. HR has been told.", ...(await removeResume(req.employee._id, req.user, { self: true })) });
});

// GET /employees/me/resume: opens the employee's own resume.
export const getMyResume = wrap(async (req, res) => {
  const file = await ownResumeFile(req.employee._id);
  return sendStoredFile(res, { ...file, disposition: "inline" });
});
