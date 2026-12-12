import multer from "multer";

import { EMPLOYEE_AREA } from "../shared/storage/fileStore.js";
import { createUploadStorage } from "../shared/storage/uploadStorage.js";

// Employee profile pictures and documents, streamed into the file store
// (area "employees") under random names (uploadFactory.js does the same for
// the other areas).

// The browser shrinks a photo to 512 px before sending it (well under
// 200 KB); this cap only stops a photo that skipped that step.
export const PROFILE_PICTURE_MAX_BYTES = 1024 * 1024; // 1 MB

const allowedTypes = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
];

const fileFilter = (req, file, cb) => {
  if (!allowedTypes.includes(file.mimetype)) {
    return cb(
      Object.assign(new Error("Only JPG, PNG, WEBP and PDF files are allowed."), { statusCode: 400 })
    );
  }

  if (
    file.fieldname === "profilePicture" &&
    !["image/jpeg", "image/png", "image/webp"].includes(file.mimetype)
  ) {
    return cb(Object.assign(new Error("Profile picture must be an image."), { statusCode: 400 }));
  }

  cb(null, true);
};

export const employeeUpload = multer({
  storage: createUploadStorage({
    area: EMPLOYEE_AREA,
    fieldLimits: { profilePicture: PROFILE_PICTURE_MAX_BYTES },
    fieldLimitMessages: { profilePicture: "The profile photo is larger than 1 MB. Choose the photo again so it can be made smaller, or use a smaller one." },
  }),
  fileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5 MB per file
    files: 26, // 1 profile picture + 25 documents (joining documents, certificates, experience letters)
  },
}).fields([
  { name: "profilePicture", maxCount: 1 },
  { name: "documents", maxCount: 25 },
]);
