// One plan for the picker pre-fill and Suggest Today's Workout, with the layoff rule.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HISTORY_LOOKBACK_DAYS, MAX_STRENGTH_REPS, planExercise, planSplitDay, suggestedToEntryFields } from "./daySuggestion";
import { LAYOFF_DAYS } from "./setSuggestions";
import { WORKOUT_SPLIT_GROUPS } from "./workoutSplits";
import { emptyExerciseSettings } from "./exerciseSettings";
import { shiftDateKey } from "./date";
import { SetEntry, WorkoutEntry } from "./types";

const TODAY = "2026-12-17";
const entry = (id: string, ago: number, name: string, sets: SetEntry[]): WorkoutEntry => {
  const dateKey = shiftDateKey(TODAY, -ago);
  return { id, dateKey, timestamp: Date.parse(`${dateKey}T12:00:00`), exerciseName: name, muscleGroups: [], sets };
};
const x = (n: number, reps: number, weight: number): SetEntry[] => Array.from({ length: n }, () => ({ reps, weight }));
const plan = (name: string, entries: WorkoutEntry[], settings = emptyExerciseSettings()) => planExercise({ split: { name }, entries, settings, today: TODAY });

describe("a long layoff eases back and never progresses", () => {
  it("87 days ago: not above its last weight, and no upward progression even though every set hit the target", () => {
    const p = plan("DB Bench Press", [entry("a", 87, "DB Bench Press", x(3, 12, 50))]); // hit 12 reps on every set
    expect(p.weight).toBeLessThan(50);
    expect(p.weight).toBeGreaterThanOrEqual(40);
    expect(p.setList.every((s) => s.weight < 50 && s.reps <= MAX_STRENGTH_REPS)).toBe(true);
    expect(p.note).toBe("Last done 12 weeks ago: weight reduced to ease back in.");
    expect(p.reasoning).toContain(p.note!);
  });

  it("about 90% of the last weight, rounded to the equipment's step", () => {
    expect(plan("Back Squat", [entry("a", 40, "Back Squat", x(3, 5, 225))]).weight).toBe(202.5);
    // a stack that moves in 5 lb steps stays on its steps
    const stack = [70, 75, 80, 85].map((w, i) => entry(`s${i}`, 120 - i * 2 - 30 + 30, "Leg Extension", x(3, 10, w))); // logged weights teach the step
    const p = plan("Leg Extension", [...stack.map((e, i) => ({ ...e, dateKey: shiftDateKey(TODAY, -(60 + (3 - i) * 7)) }))]);
    expect(p.weight % 5).toBe(0);
    expect(p.weight).toBeLessThan(85);
  });

  it("starts at 28 days, not before", () => {
    const at27 = plan("Back Squat", [entry("a", LAYOFF_DAYS - 1, "Back Squat", x(3, 5, 225))]);
    const at28 = plan("Back Squat", [entry("a", LAYOFF_DAYS, "Back Squat", x(3, 5, 225))]);
    expect(at27.weight).toBeGreaterThanOrEqual(225);
    expect(at27.note).toBeUndefined();
    expect(at28.weight).toBeLessThan(225);
    expect(at28.note).toMatch(/^Last done 4 weeks ago/);
  });

  it("at 120 days or more: no starting weight, pick one", () => {
    const p = plan("Back Squat", [entry("a", HISTORY_LOOKBACK_DAYS, "Back Squat", x(3, 5, 225))]);
    expect(p.weight).toBe(0);
    expect(p.setList.every((s) => s.weight === 0)).toBe(true);
    expect(p.reasoning).toContain("pick a starting weight");
    expect(p.note).toBeUndefined();
  });

  it("a layoff note only appears when the weight was actually reduced", () => {
    const plank = planExercise({ split: { name: "Side Plank" }, entries: [{ ...entry("a", 60, "Side Plank", [{ reps: 0, weight: 0, durationSec: 30 }]), timed: true }], today: TODAY });
    expect(plank.note).toBeUndefined();
    expect(plank.durationSec).toBe(30);
  });
});

describe("a recent session progresses normally", () => {
  it("10 days ago, every set at the target: the weight goes up by the smallest step; short of it: the same weight", () => {
    const hit = plan("DB Bench Press", [entry("a", 10, "DB Bench Press", x(3, 12, 50))]);
    expect(hit.weight).toBeGreaterThan(50);
    expect(hit.weight).toBeLessThanOrEqual(55);
    expect(hit.note).toBeUndefined();
    const short = plan("DB Bench Press", [entry("a", 10, "DB Bench Press", [{ reps: 10, weight: 50 }, { reps: 9, weight: 50 }, { reps: 8, weight: 50 }])]);
    expect(short.weight).toBe(50);
  });
});

describe("12 reps is the ceiling on a strength lift", () => {
  it("a last session of 12 reps on every set raises the weight and does not exceed 12 reps", () => {
    const p = plan("Leg Extension", [entry("a", 7, "Leg Extension", x(3, 12, 90))]);
    expect(p.weight).toBeGreaterThan(90);
    expect(p.setList.every((s) => s.reps <= MAX_STRENGTH_REPS)).toBe(true);
    const fifteen = plan("Leg Extension", [entry("a", 7, "Leg Extension", x(3, 15, 90))]);
    expect(fifteen.weight).toBeGreaterThan(90);
    expect(fifteen.setList.every((s) => s.reps <= MAX_STRENGTH_REPS)).toBe(true);
  });
});

describe("the picker pre-fill and the suggestion are the same plan", () => {
  const entries = [
    entry("a", 10, "DB Bench Press", x(3, 12, 50)),
    entry("b", 87, "Incline DB Press", x(3, 12, 45)),
    entry("c", 40, "Nautilus Leverage Chest press", x(3, 10, 90)),
    { ...entry("d", 12, "Side Plank", [{ reps: 0, weight: 0, durationSec: 35 }, { reps: 0, weight: 0, durationSec: 30 }]), timed: true },
  ];

  it("returns identical sets for every exercise of every day", () => {
    for (const day of WORKOUT_SPLIT_GROUPS.flatMap((g) => g.days)) {
      const suggested = planSplitDay({ day, entries, today: TODAY }).exercises;
      day.exercises.forEach((split, i) => {
        const picker = planExercise({ split, entries, today: TODAY }); // what the picker pre-fills
        expect(suggested[i].setList, `${day.label} ${split.name}`).toEqual(picker.setList);
        expect(suggestedToEntryFields(suggested[i]).sets, split.name).toEqual(picker.setList);
        expect(suggested[i].note).toBe(picker.note);
      });
    }
  });

  it("the picker uses the shared plan and no longer copies last time's sets", () => {
    const source = readFileSync("src/components/WorkoutSplitModal.tsx", "utf8");
    expect(source).toContain("planExercise");
    expect(source).not.toMatch(/lastEntry\.sets\.map\(\(s\) => \(\{ \.\.\.s \}\)\)/);
  });

  it("a restricted exercise still pre-fills from the plan (it just isn't checked), and the plan itself leaves restrictions alone", () => {
    const settings = { ...emptyExerciseSettings(), overrides: { "db bench press": { restricted: true, onlyThisExercise: true, restrictionNote: "restricted" } } };
    const day = WORKOUT_SPLIT_GROUPS[1].days[0];
    const suggestion = planSplitDay({ day, entries, settings, today: TODAY });
    expect(suggestion.skippedRestricted).toEqual(["DB Bench Press"]);
    const prefill = planExercise({ split: { name: "DB Bench Press" }, entries, settings, today: TODAY });
    // The existing rule that a restricted exercise is never progressed (no suggestion) still holds: it repeats the last session.
    expect(prefill.setList).toEqual(x(3, 12, 50));
    expect(prefill.reasoning).toContain("Last time");
  });
});

import { describeSetList } from "./daySuggestion";
describe("the picker shows the same Try line as the manual flow", () => {
  it("carries the progression reason and formats the sets like 'Try: 12×121, 12×143, 12×143 lb'", () => {
    const p = plan("Lat Pulldown", [entry("a", 5, "Lat Pulldown", [{ reps: 12, weight: 121 }, { reps: 12, weight: 143 }, { reps: 11, weight: 143 }])]);
    expect(describeSetList(p.setList, {})).toBe("12×121, 12×143, 12×143 lb");
    expect(p.progression).toContain("one more rep per set");
    expect(describeSetList([{ reps: 0, weight: 0, durationSec: 35 }, { reps: 0, weight: 0, durationSec: 35 }], { timed: true })).toBe("2 × 35 s");
    expect(plan("Lat Pulldown", []).progression).toBeUndefined(); // nothing to build on: no Try line
  });
});
