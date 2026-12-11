// extractPdfText with the real pdfjs-dist (legacy build, which runs in
// Node) on PDFs generated here, so a pdf.js API change breaks this test
// instead of the upload in the browser. Tesseract and canvas rendering are
// stubbed; everything that touches pdf.js is real.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";

import { OcrError, extractPdfText, extractText } from "./ocr.js";

// Minimal PDF writer: objects in order, xref offsets computed.
const buildPdf = (objects) => {
  const parts = ["%PDF-1.4\n"];
  const offsets = [];
  let length = parts[0].length;
  objects.forEach((body, index) => {
    offsets.push(length);
    const chunk = `${index + 1} 0 obj\n${body}\nendobj\n`;
    parts.push(chunk);
    length += Buffer.byteLength(chunk, "latin1");
  });
  const xref =
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` +
    offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("") +
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`;
  return Buffer.from(parts.join("") + xref, "latin1");
};

const stream = (content, dict = "") => `<< ${dict} /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`;

const LINES = [
  "Certificate of Incorporation",
  "The Corporate Identity Number of the company is U72900MH2019PTC123456",
  "The Permanent Account Number of the company is AAPCA1234F",
];

const textPdf = () =>
  buildPdf([
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    stream(`BT /F1 12 Tf 50 780 Td 16 TL ${LINES.map((line) => `(${line}) Tj T*`).join(" ")} ET`),
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ]);

// One page with only a 2x2 grey image: no text layer, like a scan.
const imagePdf = () =>
  buildPdf([
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im1 5 0 R >> >> /Contents 4 0 R >>",
    stream("q 200 0 0 200 100 500 cm /Im1 Do Q"),
    stream("\x00\xff\xff\x00", "/Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceGray /BitsPerComponent 8"),
  ]);

const asFile = (bytes, name = "proof.pdf") => new File([bytes], name, { type: "application/pdf" });

// Spies around the real loading task, to see what cleanup ran.
const spyingPdfjs = ({ breakDestroy = false } = {}) => {
  const calls = { destroy: 0, pageCleanup: 0 };
  const lib = {
    getDocument: (params) => {
      const task = pdfjs.getDocument(params);
      const originalDestroy = task.destroy.bind(task);
      task.destroy = async () => {
        calls.destroy += 1;
        await originalDestroy();
        if (breakDestroy) throw new Error("destroy failed");
      };
      return {
        get promise() {
          return task.promise.then((pdf) => {
            const getPage = pdf.getPage.bind(pdf);
            pdf.getPage = async (number) => {
              const page = await getPage(number);
              const cleanup = page.cleanup.bind(page);
              page.cleanup = (...args) => {
                calls.pageCleanup += 1;
                return cleanup(...args);
              };
              return page;
            };
            return pdf;
          });
        },
        destroy: () => task.destroy(),
      };
    },
  };
  return { lib, calls };
};

const noOcr = {
  renderPage: () => assert.fail("a page with a text layer must not be rendered"),
  recognize: () => assert.fail("a page with a text layer must not go through OCR"),
};

describe("extractPdfText with the real pdfjs-dist", () => {
  test("the installed pdf.js has the API ocr.js relies on", async () => {
    const task = pdfjs.getDocument({ data: new Uint8Array(textPdf()) });
    assert.equal(typeof task.destroy, "function", "PDFDocumentLoadingTask.destroy");
    const pdf = await task.promise;
    const page = await pdf.getPage(1);
    for (const method of ["getViewport", "getTextContent", "render", "cleanup"]) {
      assert.equal(typeof page[method], "function", `PDFPageProxy.${method}`);
    }
    const { items } = await page.getTextContent();
    assert.ok(items.some((item) => typeof item.str === "string" && "hasEOL" in item), "text items have str and hasEOL");
    await task.destroy();
  });

  test("a text PDF is read from its text layer, and cleaned up", async () => {
    const { lib, calls } = spyingPdfjs();
    const result = await extractPdfText(asFile(textPdf()), { pdfjs: lib, ...noOcr });
    for (const line of LINES) assert.ok(result.text.replace(/\s+/g, " ").includes(line), `missing: ${line}`);
    assert.deepEqual(
      { source: result.source, pages: result.pages, totalPages: result.totalPages, ocrPages: result.ocrPages },
      { source: "pdf-text", pages: 1, totalPages: 1, ocrPages: 0 }
    );
    assert.equal(calls.destroy, 1, "the loading task is destroyed");
    assert.equal(calls.pageCleanup, 1, "the page is cleaned up");
  });

  test("an image-only PDF goes to OCR", async () => {
    const { lib, calls } = spyingPdfjs();
    const rendered = [];
    const result = await extractPdfText(asFile(imagePdf()), {
      pdfjs: lib,
      renderPage: async (page) => {
        rendered.push(page.getViewport({ scale: 1 }).width);
        return "canvas";
      },
      recognize: async (image) => {
        assert.equal(image, "canvas");
        return "TEXT FROM OCR AAPCA1234F";
      },
    });
    assert.deepEqual(rendered, [595]);
    assert.equal(result.text, "TEXT FROM OCR AAPCA1234F");
    assert.equal(result.source, "pdf-ocr");
    assert.equal(result.ocrPages, 1);
    assert.equal(calls.destroy, 1);
  });

  test("a failing cleanup doesn't lose the text", async () => {
    const { lib, calls } = spyingPdfjs({ breakDestroy: true });
    const warn = console.warn;
    console.warn = () => {};
    try {
      const result = await extractPdfText(asFile(textPdf()), { pdfjs: lib, ...noOcr });
      assert.match(result.text, /AAPCA1234F/);
      assert.equal(calls.destroy, 1);
    } finally {
      console.warn = warn;
    }
  });

  test("missing cleanup methods are skipped", async () => {
    // A pdf.js without destroy()/cleanup() (e.g. a future API change).
    const lib = {
      getDocument: (params) => {
        const task = pdfjs.getDocument(params);
        return { promise: task.promise.then((pdf) => ({ numPages: pdf.numPages, getPage: async (n) => {
          const page = await pdf.getPage(n);
          return { getTextContent: () => page.getTextContent(), getViewport: (o) => page.getViewport(o) };
        } })) };
      },
    };
    const result = await extractPdfText(asFile(textPdf()), { pdfjs: lib, ...noOcr });
    assert.match(result.text, /U72900MH2019PTC123456/);
  });

  test("a broken PDF still rejects, and is cleaned up", async () => {
    const { lib, calls } = spyingPdfjs();
    const warn = console.warn;
    console.warn = () => {};
    try {
      await assert.rejects(extractPdfText(asFile(Buffer.from("not a pdf")), { pdfjs: lib, ...noOcr }));
      assert.equal(calls.destroy, 1);
    } finally {
      console.warn = warn;
    }
  });

  test("extractText passes the options through and adds timing", async () => {
    const result = await extractText(asFile(textPdf()), { pdfjs, ...noOcr });
    assert.equal(result.source, "pdf-text");
    assert.equal(typeof result.durationMs, "number");
  });
});

// Images, with image preparation and Tesseract stubbed.
describe("extractText: failure kinds and the time limit", () => {
  const image = () => new File([new Uint8Array([1, 2, 3])], "card.png", { type: "image/png" });
  const prepare = async () => "prepared";

  test("text is read: no error", async () => {
    const result = await extractText(image(), { prepare, recognize: async (input) => (input === "prepared" ? "PAN AAPCA1234F" : "") });
    assert.equal(result.text, "PAN AAPCA1234F");
    assert.equal(result.source, "image-ocr");
  });

  test("no readable text is 'empty', not a load failure", async () => {
    await assert.rejects(extractText(image(), { prepare, recognize: async () => " .. \n" }), (error) => error.kind === "empty");
  });

  test("the reader failing to load is 'load'", async () => {
    const recognize = async () => {
      throw new OcrError("load", "blocked");
    };
    await assert.rejects(extractText(image(), { prepare, recognize }), (error) => error.kind === "load");
  });

  test("an image that can't be opened is 'failed'", async () => {
    const broken = async () => {
      throw new Error("decode");
    };
    await assert.rejects(extractText(image(), { prepare: broken, recognize: async () => "x" }), (error) => error.kind === "failed");
  });

  test("past the time limit it stops with 'timeout' and ends the running worker", async () => {
    let terminated = false;
    const recognize = (input, { job }) => {
      job.workers.add({ terminate: async () => { terminated = true; } });
      return new Promise(() => {}); // never finishes
    };
    await assert.rejects(extractText(image(), { prepare, recognize, timeLimitMs: 30 }), (error) => error.kind === "timeout");
    assert.equal(terminated, true);
  });

  test("other file types are refused as 'type'", async () => {
    const doc = new File(["x"], "a.docx", { type: "application/msword" });
    await assert.rejects(extractText(doc), (error) => error.kind === "type");
  });
});
