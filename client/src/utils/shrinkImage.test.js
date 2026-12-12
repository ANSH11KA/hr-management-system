import { test } from "node:test";
import assert from "node:assert/strict";

import { fitWithin, jpegName, shrinkPhoto } from "./shrinkImage.js";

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
