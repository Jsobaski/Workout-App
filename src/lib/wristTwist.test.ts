// DB Wrist Twist: forearm pronation/supination with one light dumbbell, consistency-only.
import { describe, expect, it } from "vitest";
import { canonicalExerciseKey, lookupExerciseMapping } from "./exerciseMuscleMap";
import { resolveExerciseConfig } from "./exerciseSettings";
import { inferMappingFromName } from "./exerciseInference";
import { standardForMapping } from "./standards";
import { COMMON_EXERCISES } from "./commonExercises";
import { entryVolume, workoutSummary } from "./aggregate";
import { computeMuscleEngine } from "./muscleEngine";
import { compareSnapshots } from "./muscleComparison";
import { formatMuscleSummaryText } from "./muscleShareText";
import { CONSISTENCY_ONLY_CAP } from "./muscleScoreConfig";
import { MUSCLE_GROUPS } from "./muscleTaxonomy";
import { shiftDateKey } from "./date";
import { WorkoutEntry } from "./types";

const T = "2026-12-10";
const log = (id: string, ago: number, name: string, reps: number, weight: number, nSets = 3, extra: Partial<WorkoutEntry> = {}): WorkoutEntry => {
  const dateKey = shiftDateKey(T, -ago);
  return { id, dateKey, timestamp: Date.parse(`${dateKey}T12:00:00`), exerciseName: name, muscleGroups: [], sets: Array.from({ length: nSets }, () => ({ reps, weight })), ...extra };
};
const run = (entries: WorkoutEntry[]) => computeMuscleEngine(entries, 205, T);

const ALIASES = ["DB Wrist Twist", "Wrist Twist", "Wrist Twists", "DB Wrist Twists", "Dumbbell Wrist Twist", "Forearm Pronation Supination", "Pronation Supination", "Hammer Wrist Twist", "Wrist Rotation", "wrist twist"];

/** A normal block of training to check that nothing else moves. */
function block(): WorkoutEntry[] {
  const lifts: [string, number, number, number][] = [
    ["Back Squat", 5, 205, 3], ["Trap Bar Deadlift", 5, 245, 7], ["Bench Press", 8, 165, 2], ["Lat Pulldown", 10, 120, 3],
    ["Cable Row", 10, 110, 5], ["DB Bicep Curl", 10, 30, 4], ["Hip Thrust", 10, 185, 8], ["Cable Torso Rotation", 12, 40, 1], ["Wrist Curl (Palms Up)", 15, 25, 5],
  ];
  const out: WorkoutEntry[] = [];
  let i = 0;
  for (const [n, r, w, off] of lifts) for (let wk = 0; wk < 5; wk++) out.push(log(`b${i++}`, wk * 7 + (off % 7), n, r, w));
  return out;
}

describe("names", () => {
  it.each(ALIASES)("%s resolves to DB Wrist Twist", (name) => {
    expect(canonicalExerciseKey(name)).toBe("db wrist twist");
  });

  it("is in the exercise picker and is not restricted", () => {
    expect(COMMON_EXERCISES).toContain("DB Wrist Twist");
    const cfg = resolveExerciseConfig("Wrist Twist")!;
    expect(cfg.restricted).toBe(false);
    expect(cfg.displayName).toBe("DB Wrist Twist");
  });

  it("the keyword fallback never sends a wrist or forearm twist to Obliques, and Russian Twist still maps there", () => {
    for (const name of ["Wrist Twist (heavy)", "Forearm Twist", "Wrist Twist Machine", "Pronation Twist"]) {
      const inferred = inferMappingFromName(name)!;
      expect(inferred.mapping.muscles.map((m) => m.group), name).toEqual(["forearms"]);
    }
    for (const name of ["Russian Twist", "Landmine Twist", "Seated Cable Twist"]) {
      const s = run([log("x", 1, name, 12, 25)]).statsByGroup;
      expect(s.obliques.hasAnyData, name).toBe(true);
      expect(s.forearms.hasAnyData, name).toBe(false);
    }
    expect(canonicalExerciseKey("Russian Twist")).toBe("russian twist");
  });
});

describe("mapping and load", () => {
  const m = lookupExerciseMapping("Wrist Twist")!;

  it("is Forearms primary, consistency-only, with no secondary credit and no invented strength table", () => {
    expect(m.muscles).toEqual([{ group: "forearms", weight: 1 }]);
    expect(m.scoring.method).toBe("volumeOnly");
    expect(standardForMapping(m)).toBeNull();
  });

  it("volume is weight x reps as logged: no doubling for two sides, no bodyweight credit", () => {
    const cfg = resolveExerciseConfig("DB Wrist Twist")!;
    expect([cfg.sides, cfg.loadMultiplier, cfg.bodyweightFraction]).toEqual([1, 1, 0]);
    const session = log("a", 1, "DB Wrist Twist", 12, 10, 2);
    expect(entryVolume(session)).toBe(10 * 12 * 2); // 240
    const bw = { ...session, bodyweight: true };
    expect(workoutSummary([bw], { bodyweightLb: 205 }).bodyweightVolume).toBe(0);
    expect(workoutSummary([bw], { bodyweightLb: 205 }).totalVolume).toBe(240);
  });
});

describe("a session of 10 lb x 12 x 2", () => {
  const session = log("w", 2, "DB Wrist Twist", 12, 10, 2); // a day with no other obliques work, so a wrong Obliques mapping would show

  it("changes nothing in Obliques or any other muscle, and Forearms stays under the consistency cap", () => {
    const before = run(block()).statsByGroup;
    const after = run([...block(), session]).statsByGroup;
    for (const g of MUSCLE_GROUPS) {
      if (g.id === "forearms") continue;
      expect(after[g.id].effective, g.label).toBe(before[g.id].effective);
      expect(after[g.id].peak, g.label).toBe(before[g.id].peak);
      expect(after[g.id].hasAnyData, g.label).toBe(before[g.id].hasAnyData);
    }
    expect(after.obliques.effective).toBe(before.obliques.effective);
    expect(after.forearms.effective!).toBeLessThanOrEqual(CONSISTENCY_ONLY_CAP + 1e-9);
    expect(after.forearms.contributingExercises).toContain("DB Wrist Twist");
  });

  it("on its own it scores only Forearms, consistency-only, and never above the cap", () => {
    const s = run([session]).statsByGroup;
    expect(Object.values(s).filter((x) => x.hasAnyData).map((x) => x.group)).toEqual(["forearms"]);
    expect(s.forearms.scoringBasis).toBe("reps-time");
    expect(s.forearms.effective!).toBeLessThanOrEqual(CONSISTENCY_ONLY_CAP + 1e-9);
    const many = [1, 4, 7, 10, 13, 16, 19, 22, 25].map((a, i) => log(`m${i}`, a, "DB Wrist Twist", 12, 10, 2));
    expect(run(many).statsByGroup.forearms.effective!).toBeLessThanOrEqual(CONSISTENCY_ONLY_CAP + 1e-9);
  });

  it("the export prints the Forearms arithmetic, with the wrist twist counted only through consistency", () => {
    const exportLines = (entries: WorkoutEntry[]) => {
      const result = run(entries);
      const text = formatMuscleSummaryText({ asOfDateKey: T, bodyweightLb: 205, result, deltaByGroup: compareSnapshots(run([]).statsByGroup, result.statsByGroup), entries });
      const lines = text.split("\n");
      const start = lines.findIndex((l) => l.startsWith("- Forearms:"));
      const rest = lines.slice(start + 1);
      const end = rest.findIndex((l) => l.startsWith("- ") || l === "");
      return lines.slice(start, start + 1 + (end === -1 ? rest.length : end));
    };
    const withTwist = exportLines([...block(), session]);
    expect(withTwist.find((l) => l.includes("lb e1RM") && l.includes("DB Wrist Twist"))).toBeUndefined(); // no strength credit line for it
    const alone = exportLines([session]);
    expect(alone.find((l) => l.includes("consistency peak"))).toContain("DB Wrist Twist");
    expect(alone.find((l) => l.startsWith("    = "))).toMatch(/^ {4}= primary 0\.0 \+ consistency [\d.]+ \(.*\) = [\d.]+/);
  });
});
