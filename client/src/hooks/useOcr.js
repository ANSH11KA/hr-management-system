import { useCallback, useRef, useState } from "react";

import { extractText, ocrErrorMessage } from "../utils/ocr";

const IDLE = { status: "idle", phase: "", progress: 0, error: "", errorKind: "", source: "", text: "", meta: null };

// const ocr = useOcr();
// const text = await ocr.run(file);   // null if it failed or was superseded
// ocr.status:    "idle" | "reading" | "done" | "error"
// ocr.phase:     while reading: "loading" (getting the reader ready, slow on
//                first use) or "reading"
// ocr.error:     the message to show; ocr.errorKind: OcrError kind
//                ("load" | "timeout" | "empty" | "type" | "failed")
// ocr.meta:      { pages, totalPages, ocrPages, durationMs, fileName } once done
//                (shown in the "Show extracted text" debug view)
export default function useOcr() {
  const [state, setState] = useState(IDLE);
  const runId = useRef(0);

  const run = useCallback(async (file) => {
    const id = ++runId.current;
    const current = () => runId.current === id;
    setState({ ...IDLE, status: "reading", phase: "loading" });

    try {
      const { text, source, pages, totalPages, ocrPages, durationMs } = await extractText(file, {
        onProgress: (progress) => {
          if (current()) setState((now) => ({ ...now, progress }));
        },
        onStatus: (phase) => {
          if (current()) setState((now) => (now.phase === phase ? now : { ...now, phase }));
        },
      });

      if (!current()) return null;
      setState({
        ...IDLE,
        status: "done",
        progress: 100,
        source,
        text,
        meta: { pages, totalPages, ocrPages, durationMs, fileName: file?.name || "" },
      });
      return text;
    } catch (error) {
      console.error("OCR error:", error);
      if (!current()) return null;
      setState({ ...IDLE, status: "error", error: ocrErrorMessage(error), errorKind: error?.kind || "failed" });
      return null;
    }
  }, []);

  const reset = useCallback(() => {
    runId.current += 1;
    setState(IDLE);
  }, []);

  return { ...state, run, reset };
}
