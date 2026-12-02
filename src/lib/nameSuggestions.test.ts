import { describe, expect, it } from "vitest";
import { suggestExerciseNames } from "./nameSuggestions";
import { COMMON_EXERCISES } from "./commonExercises";
import { canonicalExerciseKey } from "./exerciseMuscleMap";

const suggest = (typed: string) => suggestExerciseNames(typed, COMMON_EXERCISES, new Set());

describe("exercise name autocomplete", () => {
  it('"Chest Fly" finds the chest fly machine (it used to show nothing)', () => {
    const found = suggest("Chest Fly");
    expect(found.length).toBeGreaterThan(0);
    expect(found).toContain("Nautilus Chest Fly");
    expect(canonicalExerciseKey("Chest Fly")).toBe("pec deck");
  });

  it("\"Pec Fly\" and \"Nautilus Pec\" find the machine too", () => {
    expect(suggest("Pec Fly")).toEqual(expect.arrayContaining(["Pec Fly", "Nautilus Pec Fly"]));
    expect(suggest("Nautilus Pec")).toContain("Nautilus Pec Fly");
  });

  it("brand and variant names are found, and library names still come first", () => {
    expect(suggest("Nautilus Chest")).toContain("Nautilus Chest Fly");
    expect(suggest("Inspiration")).toContain("Inspiration Biceps Curl");
    expect(suggest("Pec")[0]).toBe("Pec Deck");
    expect(suggest("Back Squat")[0]).toBe("Back Squat");
  });

  it("only falls back to alternative names when the library names don't fill the list, and never lists a name twice", () => {
    const found = suggest("Squat");
    expect(new Set(found.map((n) => n.toLowerCase())).size).toBe(found.length);
    expect(found.length).toBeLessThanOrEqual(6);
    expect(suggest("zzzz")).toEqual([]);
  });
});
