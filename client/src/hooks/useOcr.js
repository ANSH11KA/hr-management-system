import { useCallback, useRef, useState } from "react";

import { extractText } from "../utils/ocr";

const IDLE = { status: "idle", progress: 0, error: "", source: "", text: "", meta: null };

// const ocr = useOcr();
// const text = await ocr.run(file);   // null if it failed or was superseded
// ocr.status: "idle" | "reading" | "done" | "error"
// ocr.meta:   { pages, totalPages, ocrPages, durationMs, fileName } once done
//             (shown in the "Show extracted text" debug view)
export default function useOcr() {
  const [state, setState] = useState(IDLE);
  const runId = useRef(0);

  const run = useCallback(async (file) => {
    const id = ++runId.current;
    setState({ ...IDLE, status: "reading" });

    try {
      const { text, source, pages, totalPages, ocrPages, durationMs } = await extractText(file, {
        onProgress: (progress) => {
          if (runId.current === id) setState((current) => ({ ...current, progress }));
        },
      });

      if (runId.current !== id) return null;
      setState({
        status: "done",
        progress: 100,
        error: "",
        source,
        text,
        meta: { pages, totalPages, ocrPages, durationMs, fileName: file?.name || "" },
      });
      return text;
    } catch (error) {
      console.error("OCR error:", error);
      if (runId.current !== id) return null;
      setState({
        ...IDLE,
        status: "error",
        error: "Couldn't read text from this file. Try a clearer scan, or enter the values by hand.",
      });
      return null;
    }
  }, []);

  const reset = useCallback(() => {
    runId.current += 1;
    setState(IDLE);
  }, []);

  return { ...state, run, reset };
}
