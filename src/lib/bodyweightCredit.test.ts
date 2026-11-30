// Bodyweight credit and volume: none unless the exercise is known to carry bodyweight, and none for a weight not entered.
import { describe, expect, it } from "vitest";
import { entryVolume, workoutSummary } from "./aggregate";
import { formatWorkoutText } from "./shareText";
import { WorkoutEntry } from "./types";

const entry = (exerciseName: string, weight: number, extra: Partial<WorkoutEntry> = {}): WorkoutEntry => ({
  id: "a", dateKey: "2026-11-29", timestamp: Date.parse("2026-11-29T12:00:00"), exerciseName, muscleGroups: [],
  sets: [1, 2, 3].map(() => ({ reps: 15, weight })), ...extra,
});
const opts = { bodyweightLb: 205 };

describe("Tibialis Raise with no weight entered", () => {
  it.each(["Tibialis Raises", "Tibialis Raise", "Tib Raise", "Tib Raises", "Tibialis Raise (wall)"])(
    "%s: no bodyweight credit and no volume, with the bodyweight toggle on or off",
    (name) => {
      for (const bodyweight of [true, false]) {
        const e = entry(name, 0, { bodyweight });
        const s = workoutSummary([e], opts);
        expect(s.bodyweightVolume, `${name} bodyweight=${bodyweight}`).toBe(0);
        expect(s.loadedVolume).toBe(0);
        expect(s.totalVolume).toBe(0);
        expect(formatWorkoutText("2026-11-29", [e], opts)).toContain("Total volume: 0 lb");
        expect(formatWorkoutText("2026-11-29", [e], opts)).not.toContain("bodyweight credit");
      }
    }
  );

  it("a weight the user does enter counts as loaded volume, still with no bodyweight credit", () => {
    const e = entry("Tibialis Raises", 25, { bodyweight: true });
    const s = workoutSummary([e], opts);
    expect(s.loadedVolume).toBe(3 * 15 * 25);
    expect(s.bodyweightVolume).toBe(0);
  });
});

describe("bodyweight credit is never guessed for a name the app can't resolve", () => {
  it("an unknown exercise logged as bodyweight gets no credit (it used to get half of bodyweight per rep: 45 x 102.5 = 4,613 lb)", () => {
    const e = entry("Mystery Movement", 0, { bodyweight: true });
    expect(workoutSummary([e], opts).bodyweightVolume).toBe(0);
    expect(entryVolume(e, opts)).toBe(0);
  });

  it("movements known to carry bodyweight still get their credit", () => {
    const pullUp = entry("Pull Up", 0, { bodyweight: true });
    expect(workoutSummary([pullUp], opts).bodyweightVolume).toBeGreaterThan(0);
    const withBand = entry("Pull Up", 25, { bodyweight: true });
    expect(workoutSummary([withBand], opts).loadedVolume).toBe(3 * 15 * 25);
  });

  it("hyphenated and plural spellings of known bodyweight lifts resolve (Pull-Up used to fall through to 'needs mapping')", () => {
    for (const name of ["Pull-Up", "Pull-Ups", "Pull Ups", "Pullups"]) {
      expect(workoutSummary([entry(name, 0, { bodyweight: true })], opts).bodyweightVolume, name).toBeGreaterThan(0);
    }
  });

  it("the bodyweight toggle alone adds nothing for a zero-fraction exercise (planks, clamshells, tibialis)", () => {
    for (const name of ["Plank", "Clamshells with Band", "Tibialis Raises"]) {
      expect(workoutSummary([entry(name, 0, { bodyweight: true })], opts).bodyweightVolume, name).toBe(0);
    }
  });
});
