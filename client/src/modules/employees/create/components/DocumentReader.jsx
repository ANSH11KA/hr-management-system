import { useState } from "react";
import { QrCode, ScanText } from "lucide-react";

import FileDrop from "../../../../components/form/FileDrop";
import useOcr from "../../../../hooks/useOcr";
import { decodeAadhaarQrText } from "../../ocr/aadhaarQr";
import { extractAadhaarFields } from "../../ocr/aadhaarExtract";
import { extractPanFields } from "../../ocr/panExtract";
import { extractChequeFields } from "../../ocr/chequeExtract";
import { scanQrFromFile } from "../../ocr/qrScan";
import { storedRead } from "../autoVerify";

// Reads one document in the browser and hands what it said to onRead(kind,
// read); the page fills and verifies the fields (autoVerify.js). Nothing
// leaves the browser; the file itself isn't kept (attach a copy under
// Joining documents if it should be stored).
//
// Aadhaar: the Secure QR first (UIDAI's signed data, more reliable than
// OCR); OCR of the printed text only if no QR is found. Only the last 4
// digits of the number are ever kept.

const KINDS = {
  aadhaar: { title: "Aadhaar card", prompt: "Drop the Aadhaar card (front, or the QR side)", extract: extractAadhaarFields },
  pan: { title: "PAN card", prompt: "Drop the PAN card", extract: extractPanFields },
  cheque: { title: "Cancelled cheque", prompt: "Drop the cancelled cheque", extract: extractChequeFields },
};

const SOURCE_LABELS = {
  "secure-qr": "From the Aadhaar Secure QR",
  "legacy-qr": "From the Aadhaar QR (older format)",
  ocr: "Read from the printed text (check each value)",
};

export default function DocumentReader({ kind, onRead }) {
  const config = KINDS[kind];
  const ocr = useOcr();
  const [file, setFile] = useState(null);
  const [step, setStep] = useState("idle"); // idle | qr | ocr | review | error
  const [read, setRead] = useState(null);
  const [message, setMessage] = useState("");

  const reset = () => {
    ocr.reset();
    setFile(null);
    setRead(null);
    setStep("idle");
    setMessage("");
  };

  const start = async (picked) => {
    const next = Array.isArray(picked) ? picked[0] : picked;
    if (!next) return;
    reset();
    setFile(next);

    if (kind === "aadhaar") {
      setStep("qr");
      try {
        const qrText = await scanQrFromFile(next);
        const decoded = qrText ? await decodeAadhaarQrText(qrText) : null;
        if (decoded) {
          setRead(decoded);
          onRead(kind, storedRead(kind, decoded));
          setStep("review");
          return;
        }
        setMessage(qrText ? "The QR code isn't an Aadhaar Secure QR. Reading the printed text instead." : "No QR code found. Reading the printed text instead.");
      } catch {
        setMessage("The QR code couldn't be read. Reading the printed text instead.");
      }
    }

    setStep("ocr");
    const text = await ocr.run(next);
    if (text === null) {
      setStep("error");
      return;
    }
    const extracted = config.extract(text);
    setRead(extracted);
    onRead(kind, storedRead(kind, extracted));
    setStep("review");
  };


  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-sm font-medium text-slate-800">
        {kind === "aadhaar" ? <QrCode size={16} aria-hidden="true" /> : <ScanText size={16} aria-hidden="true" />}
        {config.title}
        <span className="text-xs font-normal text-slate-500">Read in your browser; the file isn't uploaded.</span>
      </div>

      <FileDrop id={`read-${kind}`} value={file} onChange={start} prompt={config.prompt} compact />

      {message && <p className="text-xs text-slate-600">{message}</p>}

      {step === "qr" && (
        <p role="status" className="text-sm text-slate-600">
          Looking for the Secure QR…
        </p>
      )}
      {step === "ocr" && (
        <p role="status" className="text-sm text-slate-600">
          Reading the text… {ocr.progress ? `${Math.round(ocr.progress)}%` : ""}
        </p>
      )}
      {step === "error" && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {ocr.error || "Couldn't read this file. Enter the values by hand."}
        </p>
      )}

      {step === "review" && (
        <p role="status" className="text-xs text-slate-600">
          {kind === "aadhaar" ? SOURCE_LABELS[read?.source] : "Read from the printed text"}. The values are below.
        </p>
      )}
    </div>
  );
}
