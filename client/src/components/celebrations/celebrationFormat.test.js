// Celebrations on the dashboard: labels, and the calendar tags (letters and
// colours) for birthdays and work anniversaries.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { awardTypeLabel, dayLabel, initials, yearsText } from "./celebrationFormat.js";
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
    for (const kind of Object.keys(TAGS)) {
      const [bg, fg] = [luminance(colour(`tag-${kind}-bg`)), luminance(colour(`tag-${kind}-fg`))];
      const ratio = (Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05);
      assert.ok(ratio >= 4.5, `${kind}: ${ratio.toFixed(2)}`);
    }
  });
});
