import { useState } from "react";

import useOcr from "../../../hooks/useOcr";
import { fetchCompanyDocument } from "../services/companyProfileService";
import { errMsg } from "../../../api";

// Re-reads the registration proof saved in Basic info, so Legal and Tax can
// offer their own OCR values. Nothing is applied until the user picks rows.
//   read(buildRows): buildRows(text) -> OcrReviewTable rows
export default function useProofOcr(company) {
  const ocr = useOcr();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const proof = company.registrationProofDocument;

  const read = async (buildRows) => {
    setRows(null);
    setError("");
    try {
      const file = await fetchCompanyDocument(company._id, proof);
      const text = await ocr.run(file);
      if (text !== null) setRows(buildRows(text));
    } catch (failure) {
      setError(errMsg(failure));
    }
  };

  const discard = () => {
    setRows(null);
    setError("");
    ocr.reset();
  };

  return { ocr, rows, error, read, discard, available: Boolean(proof?._id) };
}
