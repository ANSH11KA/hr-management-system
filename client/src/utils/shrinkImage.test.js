import { test } from "node:test";
import assert from "node:assert/strict";

import { DOCUMENT_MAX_SIDE, fitWithin, jpegName, shrinkDocumentImage, shrinkDocumentImages, shrinkPhoto } from "./shrinkImage.js";

test("fits the longest side within 512 px, keeping the shape and never enlarging", () => {
  assert.deepEqual(fitWithin(4000, 3000), { width: 512, height: 384 });
  assert.deepEqual(fitWithin(3000, 4000), { width: 384, height: 512 });
  assert.deepEqual(fitWithin(1080, 1080), { width: 512, height: 512 });
  assert.deepEqual(fitWithin(300, 200), { width: 300, height: 200 });
  assert.deepEqual(fitWithin(10000, 10), { width: 512, height: 1 });
});

test("the shrunk photo is named .jpg", () => {
  assert.equal(jpegName("me.PNG"), "me.jpg");
  assert.equal(jpegName("passport photo.jpeg"), "passport photo.jpg");
  assert.equal(jpegName(""), "photo.jpg");
});

test("anything that isn't a photo the browser can read is passed through", async () => {
  const pdf = { type: "application/pdf", size: 10, name: "a.pdf" };
  assert.equal(await shrinkPhoto(pdf), pdf);
  assert.equal(await shrinkPhoto(null), null);
});

test("documents: 2000 px; a PDF is never changed", async () => {
  assert.equal(DOCUMENT_MAX_SIDE, 2000);
  assert.deepEqual(fitWithin(4032, 3024, DOCUMENT_MAX_SIDE), { width: 2000, height: 1500 });
  const pdf = { type: "application/pdf", size: 4 * 1024 * 1024, name: "scan.pdf" };
  assert.equal(await shrinkDocumentImage(pdf), pdf);
  assert.deepEqual(await shrinkDocumentImages([pdf, pdf]), [pdf, pdf]);
});
