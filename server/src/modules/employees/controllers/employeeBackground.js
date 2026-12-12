// Education, emergency contacts, previous employment and references
// (services/employeeBackgroundService.js). HR and the employee only.
import { wrap } from "../../../shared/utils/wrap.js";
import { scopeLevel } from "../services/teamScope.js";
import { addBackgroundDocument, getBackground, saveBackground, saveOwnContacts } from "../services/employeeBackgroundService.js";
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
// kind "certificate" or "experienceLetter".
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
