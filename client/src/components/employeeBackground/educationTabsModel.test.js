// The education tabs' helpers: the order, which tab holds a field (so an
// error in a closed tab opens it), what counts as an entry.
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { TABS, filledCertification, filledQualification, tabOfPath } from "./educationTabsModel.js";

describe("education tabs", () => {
  it("in the order asked for", () => {
    assert.deepEqual(TABS.map((t) => t.label), ["High School", "Intermediate", "Vocational", "Graduate", "Post Graduate", "Doctorate", "Post Doctorate", "Certifications", "Resume"]);
  });
  it("the tab of a field, by the entry's level", () => {
    const bg = { education: [{ level: "Higher Education" }, { level: "Post Doctorate" }, { level: "" }] };
    assert.equal(tabOfPath(bg, "education.0.stream"), "intermediate");
    assert.equal(tabOfPath(bg, "education.1.fromYear"), "postDoctorate");
    assert.equal(tabOfPath(bg, "education.2.level"), "", "no tab: it waits above the tabs");
    assert.equal(tabOfPath(bg, "certifications.3.issueDate"), "certifications");
    assert.equal(tabOfPath(bg, "emergencyContacts.0.phone"), "");
  });
  it("a new entry with only its level is not counted", () => {
    assert.equal(filledQualification({ level: "Graduate", marksType: "percentage" }), false);
    assert.equal(filledQualification({ level: "Graduate", course: "B.Com" }), true);
    assert.equal(filledCertification({}), false);
    assert.equal(filledCertification({ name: "AWS" }), true);
  });
});
