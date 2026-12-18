// Reverse Curl: overhand-grip curl, forearms primary and consistency-only, biceps minor only.
import { describe, expect, it } from "vitest";
import { canonicalExerciseKey, lookupExerciseMapping } from "./exerciseMuscleMap";
import { resolveExerciseConfig } from "./exerciseSettings";
import { inferMuscleGroups } from "./muscleGroups";
import { standardForMapping } from "./standards";
import { COMMON_EXERCISES } from "./commonExercises";
import { entryVolume, workoutSummary } from "./aggregate";
import { computeMuscleEngine } from "./muscleEngine";
import { compareSnapshots } from "./muscleComparison";
import { formatMuscleSummaryText } from "./muscleShareText";
import { splitGroup } from "./workoutSplits";
import { MUSCLE_GROUPS } from "./muscleTaxonomy";
import { shiftDateKey } from "./date";
import { WorkoutEntry } from "./types";

const T = "2026-12-18";
const log = (id: string, ago: number, name: string, reps: number, weight: number, nSets = 3): WorkoutEntry => {
  const dateKey = shiftDateKey(T, -ago);
  return { id, dateKey, timestamp: Date.parse(`${dateKey}T12:00:00`), exerciseName: name, muscleGroups: [], sets: Array.from({ length: nSets }, () => ({ reps, weight })) };
};
const run = (entries: WorkoutEntry[]) => computeMuscleEngine(entries, 205, T);
const ALIASES = ["Reverse Curl", "Reverse Curls", "EZ Bar Reverse Curl", "Cable Reverse Curl", "Cable EZ Bar Reverse Curl", "Cable EZ Curl Bar Reverse Curl", "Reverse Grip Curl", "Overhand Curl", "reverse curl"];

function block(): WorkoutEntry[] {
  const lifts: [string, number, number, number][] = [
    ["Back Squat", 5, 205, 3], ["Bench Press", 8, 165, 2], ["Lat Pulldown", 10, 120, 3], ["Cable Row", 10, 110, 5],
    ["DB Bicep Curl", 10, 30, 4], ["Hammer Curl", 10, 30, 6], ["Wrist Curl (Palms Up)", 15, 25, 5], ["Hip Thrust", 10, 185, 8],
  ];
  const out: WorkoutEntry[] = [];
  let i = 0;
  for (const [n, r, w, off] of lifts) for (let wk = 0; wk < 5; wk++) out.push(log(`b${i++}`, wk * 7 + (off % 7), n, r, w));
  return out;
}

describe("names", () => {
  it.each(ALIASES)("%s resolves to Reverse Curl", (name) => {
    expect(canonicalExerciseKey(name)).toBe("reverse curl");
    expect(resolveExerciseConfig(name)!.displayName).toBe("Reverse Curl");
  });

  it("is in the picker, not restricted, and in the Speed 1 and Strength 3 lists after the biceps curl", () => {
    expect(COMMON_EXERCISES).toContain("Reverse Curl");
    expect(resolveExerciseConfig("Cable EZ Curl Bar Reverse Curl")!.restricted).toBe(false);
    const names = (group: string, day: string) => splitGroup(group).days.find((d) => d.label.startsWith(day))!.exercises.map((e) => e.name);
    const speed1 = names("golf", "Speed 1");
    expect(speed1.indexOf("Reverse Curl")).toBe(speed1.indexOf("Single Arm Biceps Curl Machine") + 1);
    const strength3 = names("strength", "Strength 3");
    expect(strength3.indexOf("Reverse Curl")).toBe(strength3.indexOf("Hammer Curl") + 1);
  });

  it("the keyword fallback never sends these to Biceps (curl) or lunges (reverse), and other names are unchanged", () => {
    for (const name of ALIASES) {
      const groups = inferMuscleGroups(name);
      expect(groups, name).toEqual(["Forearms"]);
    }
    expect(inferMuscleGroups("Hammer Curl")).toContain("Biceps");
    expect(inferMuscleGroups("DB Bicep Curl")).toContain("Biceps");
    expect(inferMuscleGroups("DB Reverse Lunge")).toEqual(expect.arrayContaining(["Quads", "Glutes"]));
    expect(inferMuscleGroups("DB Reverse Lunge")).not.toContain("Forearms");
    expect(canonicalExerciseKey("DB Reverse Lunge")).toBe("db reverse lunge");
    expect(canonicalExerciseKey("Hammer Curl")).toBe("hammer curl");
    expect(lookupExerciseMapping("Hammer Curl")!.muscles.find((m) => m.group === "biceps")!.weight).toBe(1);
    expect(lookupExerciseMapping("DB Reverse Lunge")!.muscles.map((m) => m.group)).toEqual(["quads", "glutes", "hamstrings"]);
  });
});

describe("mapping and load", () => {
  const m = lookupExerciseMapping("Reverse Grip Curl")!;

  it("is Forearms primary, consistency-only, Biceps minor only, no bodyweight credit", () => {
    expect(m.muscles.filter((x) => x.weight >= 1).map((x) => x.group)).toEqual(["forearms"]);
    const biceps = m.muscles.find((x) => x.group === "biceps")!;
    expect(biceps.weight).toBeLessThan(0.4); // minor, not secondary
    expect(m.muscles.map((x) => x.group).sort()).toEqual(["biceps", "forearms"]);
    expect(m.scoring.method).toBe("volumeOnly");
    expect(standardForMapping(m)).toBeNull(); // no strength table invented
    expect(m.bodyweightFraction).toBe(0);
  });

  it("volume is weight x reps as logged, with no doubling and no bodyweight credit", () => {
    const e = log("a", 1, "Cable Reverse Curl", 12, 30);
    expect(entryVolume(e)).toBe(30 * 12 * 3);
    const cfg = resolveExerciseConfig("Cable Reverse Curl")!;
    expect([cfg.sides, cfg.loadMultiplier, cfg.bodyweightFraction]).toEqual([1, 1, 0]);
    expect(workoutSummary([{ ...e, bodyweight: true }], { bodyweightLb: 205 }).bodyweightVolume).toBe(0);
  });
});

describe("a session of Reverse Curl 30 lb x 12 x 3", () => {
  const session = log("rc", 2, "Reverse Curl", 12, 30, 3); // a day with no biceps work, so any biceps credit would show

  it("leaves Biceps and every other muscle unchanged, and only adds to the Forearms consistency bonus", () => {
    const before = run(block()).statsByGroup;
    const after = run([...block(), session]).statsByGroup;
    for (const g of MUSCLE_GROUPS) {
      if (g.id === "forearms") continue;
      expect(after[g.id].effective, g.label).toBe(before[g.id].effective);
      expect(after[g.id].peak, g.label).toBe(before[g.id].peak);
      expect(after[g.id].hasAnyData, g.label).toBe(before[g.id].hasAnyData);
    }
    expect(after.biceps.effective).toBe(before.biceps.effective);
    const fa = after.forearms.arithmetic!;
    const fb = before.forearms.arithmetic!;
    expect(fa.primary.peak).toBeCloseTo(fb.primary.peak, 9); // the wrist curl term is untouched
    expect(fa.consistency.points).toBeGreaterThan(fb.consistency.points); // only the consistency bonus moves
    expect(after.forearms.exerciseScores.some((e) => e.name === "Reverse Curl")).toBe(false); // no strength credit line for it
  });

  it("on its own, Forearms is scored by consistency and Biceps only gets incidental (minor) credit: no strength score, capped under Developing", () => {
    const s = run([session]).statsByGroup;
    expect(s.forearms.scoringBasis).toBe("reps-time");
    expect(s.forearms.exerciseScores).toEqual([]);
    expect(s.biceps.exerciseScores).toEqual([]); // no lift credit for Biceps at all
    expect(s.biceps.effective!).toBeLessThan(20);
    expect(s.biceps.arithmetic!.incidentalOnly).toBe(true);
    expect(Object.values(s).filter((x) => x.hasAnyData).map((x) => x.group).sort()).toEqual(["biceps", "forearms"]);
  });

  it("minor credit is the app's usual kind: it can only add a sliver of consistency, never lift credit, to a muscle that is already trained", () => {
    // Biceps trained once in four weeks (so its small consistency bonus is not already full).
    const sparse = [log("c", 20, "DB Bicep Curl", 10, 30)];
    const before = run(sparse).statsByGroup.biceps;
    const after = run([...sparse, session]).statsByGroup.biceps;
    expect(after.arithmetic!.primary.peak).toBeCloseTo(before.arithmetic!.primary.peak, 9); // the lift term is untouched
    expect(Math.abs(after.effective! - before.effective!)).toBeLessThan(0.25);
  });

  it("the export prints the Forearms arithmetic", () => {
    const entries = [...block(), session];
    const result = run(entries);
    const text = formatMuscleSummaryText({ asOfDateKey: T, bodyweightLb: 205, result, deltaByGroup: compareSnapshots(run([]).statsByGroup, result.statsByGroup), entries });
    const lines = text.split("\n");
    const start = lines.findIndex((l) => l.startsWith("- Forearms:"));
    expect(lines.slice(start).find((l) => l.startsWith("    = "))).toMatch(/consistency/);
  });
});
