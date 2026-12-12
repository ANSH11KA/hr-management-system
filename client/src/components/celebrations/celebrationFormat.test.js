// Celebrations on the dashboard: labels, and the calendar tags (letters and
// colours) for birthdays and work anniversaries.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { AVATAR_TINTS, awardTypeLabel, dayLabel, dayMonth, givenOn, inDaysLabel, initials, roleLine, tintFor, weekdayDate, yearsText } from "./celebrationFormat.js";
import { TAGS, dayItems, kindsByDay, withCelebrations } from "../home/calendarUtils.js";

describe("celebration labels", () => {
  test("today, tomorrow, then weekday and date without a year", () => {
    assert.equal(dayLabel("2026-12-12", "2026-12-12"), "Today");
    assert.equal(dayLabel("2026-12-13", "2026-12-12"), "Tomorrow");
    assert.equal(dayLabel("2027-01-01", "2026-12-31"), "Tomorrow");
    const later = dayLabel("2026-12-15", "2026-12-12");
    assert.match(later, /15/);
    assert.doesNotMatch(later, /2026/);
  });

  test("years, initials and award names", () => {
    assert.equal(yearsText(1), "1 year");
    assert.equal(yearsText(5), "5 years");
    assert.equal(initials("Asha  Rao Kumar"), "AR");
    assert.equal(initials(""), "?");
    assert.equal(awardTypeLabel("month"), "Employee of the Month");
  });
});

describe("Celebrations page labels", () => {
  test("day and month only for a birthday; weekday and date; in N days", () => {
    assert.equal(dayMonth("2026-12-15"), "15 Dec");
    assert.doesNotMatch(dayMonth("2026-12-15"), /2026/);
    assert.match(weekdayDate("2026-12-15"), /Tue/);
    assert.doesNotMatch(weekdayDate("2026-12-15"), /2026/);
    assert.equal(inDaysLabel("2026-12-13", "2026-12-12"), "Tomorrow");
    assert.equal(inDaysLabel("2026-12-15", "2026-12-12"), "In 3 days");
    assert.equal(inDaysLabel("2027-01-02", "2026-12-30"), "In 3 days");
  });

  test("role line, award date, a steady tint per name", () => {
    assert.equal(roleLine({ designation: "Lead", department: "Ops" }), "Lead · Ops");
    assert.equal(roleLine({ department: "Ops" }), "Ops");
    assert.equal(roleLine({}), "");
    assert.match(givenOn("2026-12-12T06:00:00Z"), /12 Dec 2026/);
    assert.equal(tintFor("Asha Rao"), tintFor("Asha Rao"));
    assert.ok(AVATAR_TINTS.includes(tintFor("")));
  });
});

describe("calendar tags for celebrations", () => {
  const items = [
    { kind: "birthday", date: "2026-12-14", employee: { _id: "a", name: "Asha Rao" } },
    { kind: "birthday", date: "2026-12-14", employee: { _id: "b", name: "Me" }, self: true, hidden: true },
    { kind: "anniversary", date: "2026-12-14", years: 3, employee: { _id: "c", name: "Ravi Sen" } },
  ];
  const calendar = withCelebrations({ holidays: [], announcements: [], tasks: [] }, items);

  test("counted per day and listed on the day", () => {
    assert.deepEqual(kindsByDay(calendar)["2026-12-14"], { birthday: 2, anniversary: 1 });
    const day = dayItems(calendar, "2026-12-14");
    assert.deepEqual(day.map((d) => [d.kind, d.title, d.note]), [
      ["birthday", "Asha Rao", "Birthday"],
      ["birthday", "Me", "Birthday (hidden from others)"],
      ["anniversary", "Ravi Sen", "3 years at the company"],
    ]);
    assert.equal(new Set(day.map((d) => d.id)).size, 3);
  });

  test("each tag has its own letter", () => {
    const letters = Object.values(TAGS).map((t) => t.letter);
    assert.equal(new Set(letters).size, letters.length);
    assert.equal(TAGS.birthday.letter, "B");
    assert.equal(TAGS.anniversary.letter, "W");
  });

  // WCAG contrast of each tag's text on its background (index.css), as
  // for the existing tags: at least 4.5:1 for the small bold letters.
  test("every tag's colours have a contrast of at least 4.5:1", () => {
    const css = fs.readFileSync(new URL("../../index.css", import.meta.url), "utf8");
    const colour = (name) => {
      const match = css.match(new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})`));
      assert.ok(match, name);
      return match[1];
    };
    const luminance = (hex) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (a, b) => {
      const [x, y] = [luminance(a), luminance(b)];
      return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
    };
    // The award tag (Celebrations page and cards) as well as the calendar tags.
    for (const kind of [...Object.keys(TAGS), "award"]) {
      const ratio = contrast(colour(`tag-${kind}-bg`), colour(`tag-${kind}-fg`));
      assert.ok(ratio >= 4.5, `${kind}: ${ratio.toFixed(2)}`);
    }
    // The design's colours, exactly.
    assert.deepEqual(["birthday-bg", "birthday-fg", "anniversary-bg", "anniversary-fg", "award-bg", "award-fg"].map((k) => colour(`tag-${k}`).toLowerCase()), ["#fce4ec", "#8a1c4a", "#eae6fb", "#4a2fa3", "#fff3dc", "#8a4b00"]);
    // Initials (ink) on every avatar tint; muted text on white.
    for (const tint of AVATAR_TINTS) assert.ok(contrast(tint, colour("ink")) >= 4.5, tint);
    assert.ok(contrast("#ffffff", colour("ink-muted")) >= 4.5);
  });
});

// The page and its parts: no year of birth or age is ever formatted, and
// photos come only through the protected route (no file path or name).
describe("page code", () => {
  const read = (file) => fs.readFileSync(new URL(file, import.meta.url), "utf8");
  const files = ["../../pages/Celebrations.jsx", "./Photo.jsx", "./CelebrationsCard.jsx", "./RecognitionCard.jsx"];
  test("no date of birth, age or file path", () => {
    for (const file of files) {
      const source = read(file);
      assert.doesNotMatch(source, /dateOfBirth|\.age\b|getFullYear|profilePicture|filename|private_uploads/i, file);
    }
  });
  test("photos through /celebrations/photo with the name as alt text", () => {
    assert.match(read("./celebrationUtils.js"), /\/celebrations\/photo\/\$\{employeeId\}/);
    assert.match(read("./Photo.jsx"), /alt=\{name\}/);
    assert.match(read("./Photo.jsx"), /aria-label=\{name\}/);
  });
});

describe("Profile photo note", () => {
  test("the exact sentence, shown beside the birthday switch", async () => {
    const { PHOTO_NOTE } = await import("./celebrationFormat.js");
    assert.equal(PHOTO_NOTE, "Your photo is shown to colleagues on the Celebrations page when you have a birthday, a work anniversary or an award. Hiding your birthday also hides your photo for it.");
    const source = fs.readFileSync(new URL("./ProfileCelebrations.jsx", import.meta.url), "utf8");
    assert.match(source, /\{PHOTO_NOTE\}/);
    assert.ok(source.indexOf("{PHOTO_NOTE}") > source.indexOf("Show my birthday to colleagues"), "after the switch label");
  });
});
