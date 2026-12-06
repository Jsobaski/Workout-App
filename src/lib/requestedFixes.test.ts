// Provisional rule, consistency-only cap, machine aliases, keyword rules, side plank and straight-arm pulldown.
import { describe, expect, it } from "vitest";
import { computeMuscleEngine, tierForScore } from "./muscleEngine";
import { compareSnapshots } from "./muscleComparison";
import { formatMuscleSummaryText } from "./muscleShareText";
import { canonicalExerciseKey, lookupExerciseMapping } from "./exerciseMuscleMap";
import { inferMappingFromName } from "./exerciseInference";
import { standardForMapping } from "./standards";
import { workoutSummary } from "./aggregate";
import { CONSISTENCY_ONLY_CAP, PROVISIONAL_MIN_SESSIONS } from "./muscleScoreConfig";
import { shiftDateKey } from "./date";
import { WorkoutEntry } from "./types";

const T = "2026-12-05";
const log = (id: string, ago: number, name: string, reps: number, weight: number, extra: Partial<WorkoutEntry> = {}): WorkoutEntry => {
  const dateKey = shiftDateKey(T, -ago);
  return { id, dateKey, timestamp: Date.parse(`${dateKey}T12:00:00`), exerciseName: name, muscleGroups: [], sets: [1, 2, 3].map(() => ({ reps, weight })), ...extra };
};
const run = (entries: WorkoutEntry[], bw = 205) => computeMuscleEngine(entries, bw, T);

describe("1) PROVISIONAL applies to a new lift that leads, whatever else the muscle has", () => {
  const curls = [20, 14, 8, 3].map((a, i) => log(`c${i}`, a, "DB Bicep Curl", 10, 30));
  const biceps = [...curls, log("m", 1, "Single Arm Biceps Curl Machine", 10, 60)];
  const thrusts = [20, 14, 8, 3].map((a, i) => log(`t${i}`, a, "Hip Thrust", 10, 185));
  const glutes = [...thrusts, ...[4, 1].map((a, i) => log(`g${i}`, a, "Glute Press Machine", 10, 140))];

  it("Biceps: the 1-session machine leads, so it is PROVISIONAL and the shown tier is one below the computed one", () => {
    const s = run(biceps).statsByGroup.biceps;
    expect(s.bestLift!.exerciseName).toBe("Single Arm Biceps Curl Machine");
    expect(s.provisionalSessions).toBe(1);
    expect(s.provisional).toBe(true);
    expect(tierForScore(s.uncappedEffective!).label).toBe("Strong");
    expect(tierForScore(s.effective!).label).toBe("Solid");
  });

  it("Glutes: 2 sessions of the glute press is PROVISIONAL; the third session ends it", () => {
    const s = run(glutes).statsByGroup.glutes;
    expect(s.bestLift!.exerciseName).toBe("Glute Press Machine");
    expect(s.provisionalSessions).toBe(2);
    expect(s.provisional).toBe(true);
    expect(tierForScore(s.effective!).minScore).toBeLessThan(tierForScore(s.uncappedEffective!).minScore);
    const third = run([...glutes, log("g3", 0, "Glute Press Machine", 10, 140)]).statsByGroup.glutes;
    expect(third.provisionalSessions).toBe(PROVISIONAL_MIN_SESSIONS);
    expect(third.provisional).toBe(false);
  });

  it("changes no raw score: the computed values are exactly what they were before the rule applied", () => {
    const b = run(biceps).statsByGroup.biceps;
    expect(b.peakRaw!).toBeCloseTo(76.01, 1);
    expect(b.uncappedEffective!).toBeCloseTo(76.01, 1);
    const g = run(glutes).statsByGroup.glutes;
    expect(g.peakRaw!).toBeCloseTo(90.09, 1);
    expect(g.uncappedEffective!).toBeCloseTo(83.1, 1);
  });

  it("the hold never drops the muscle below what its established lifts support", () => {
    const s = run(biceps).statsByGroup.biceps;
    const curlsOnly = run(curls).statsByGroup.biceps;
    expect(s.effective!).toBeGreaterThanOrEqual(curlsOnly.effective! - 1e-9);
  });

  it("sessions are counted per lift group: distinct days across the exercise and the lifts grouped with it, not per name", () => {
    const sameDayTwice = [log("a", 5, "Glute Press Machine", 10, 140), log("b", 5, "Glute Press Machine", 8, 150), log("c", 2, "Glute Press Machine", 10, 140)];
    expect(run(sameDayTwice).statsByGroup.glutes.provisionalSessions).toBe(2); // two days, three entries
  });
});

describe("2) consistency-only muscles can never read Strong or Elite", () => {
  const planks = (n: number) => Array.from({ length: n }, (_, i): WorkoutEntry => {
    const dateKey = shiftDateKey(T, -(1 + i * 3));
    return { id: `p${i}`, dateKey, timestamp: Date.parse(`${dateKey}T12:00:00`), exerciseName: "Plank", muscleGroups: [], timed: true, sets: [{ reps: 0, weight: 0, durationSec: 60 }] };
  });

  it("Abs from attendance alone tops out at 59.9 (Solid), at any bodyweight", () => {
    for (const bw of [150, 205, 260]) {
      const abs = run(planks(9), bw).statsByGroup.abs;
      expect(abs.scoringBasis).toBe("reps-time");
      expect(abs.effective!).toBeLessThanOrEqual(CONSISTENCY_ONLY_CAP + 1e-9);
      expect(abs.effective!).toBeCloseTo(CONSISTENCY_ONLY_CAP, 6);
      expect(tierForScore(abs.effective!).label).toBe("Solid");
    }
  });

  it("Obliques (rotation work) is capped the same way, and a strength-scored muscle is not", () => {
    const rot = Array.from({ length: 9 }, (_, i) => log(`r${i}`, 1 + i * 3, "Cable Torso Rotation", 12, 40));
    expect(run(rot).statsByGroup.obliques.effective!).toBeLessThanOrEqual(CONSISTENCY_ONLY_CAP + 1e-9);
    const squats = [20, 14, 8, 3].map((a, i) => log(`s${i}`, a, "Back Squat", 5, 315));
    expect(run(squats).statsByGroup.quads.effective!).toBeGreaterThan(CONSISTENCY_ONLY_CAP);
  });

  it("the cap does not hide decay, and the export says it was applied", () => {
    const result = run(planks(9));
    const text = formatMuscleSummaryText({ asOfDateKey: T, bodyweightLb: 205, result, deltaByGroup: compareSnapshots(run([]).statsByGroup, result.statsByGroup), entries: planks(9) });
    expect(text).toContain("consistency-only muscle (no strength table), capped at 59.9");
    const later = computeMuscleEngine(planks(9), 205, shiftDateKey(T, 38)).statsByGroup.abs;
    expect(later.effective!).toBeLessThan(CONSISTENCY_ONLY_CAP - 1);
  });
});

describe("3) the same machine under any name gives the same score", () => {
  const sets = (name: string) => [14, 9, 4].map((a, i) => log(`${name}${i}`, a, name, 15, 70));
  const names = {
    abduction: ["Hip Abduction Machine", "Hip Abductor", "Abductor Machine", "Outer Thigh Machine", "Nautilus Hip Abduction"],
    adduction: ["Hip Adduction Machine", "Hip Adductor", "Adductor Machine", "Inner Thigh Machine", "Nautilus Hip Adduction"],
  };

  it("every abduction name resolves to the Hip Abduction Machine and scores identically", () => {
    for (const n of names.abduction) expect(canonicalExerciseKey(n), n).toBe("hip abduction machine");
    const reference = run(sets(names.abduction[0])).statsByGroup.glutes;
    for (const n of names.abduction) {
      const s = run(sets(n)).statsByGroup.glutes;
      expect(s.effective, n).toBeCloseTo(reference.effective!, 9);
      expect(s.peak, n).toBeCloseTo(reference.peak!, 9);
    }
  });

  it("every adduction name resolves to the Hip Adduction Machine, whose mapping is unchanged", () => {
    for (const n of names.adduction) expect(canonicalExerciseKey(n), n).toBe("hip adduction machine");
    expect(lookupExerciseMapping("Hip Adduction Machine")!.muscles).toEqual([{ group: "quads", weight: 0.4 }, { group: "glutes", weight: 0.4 }]);
    const reference = run(sets(names.adduction[0])).statsByGroup;
    for (const n of names.adduction) {
      const s = run(sets(n)).statsByGroup;
      expect(s.glutes.effective, n).toBeCloseTo(reference.glutes.effective!, 9);
      expect(s.quads.effective, n).toBeCloseTo(reference.quads.effective!, 9);
    }
  });
});

describe("4) rotation / torso keywords don't catch other movements", () => {
  it.each(["Hip Internal Rotation", "Hip External Rotation", "Ankle Rotation", "Shoulder Rotation", "Thoracic Rotation", "Cable External Rotation", "Torso Row", "Seated Row Torso Machine", "Torso Press Machine", "Torso Curl", "Rotation Pulldown"])(
    "%s stays unmapped and appears under Needs mapping",
    (name) => {
      expect(inferMappingFromName(name), name).toBeNull();
      expect(run([log("x", 1, name, 10, 40)]).needsMapping).toEqual([name]);
    }
  );

  it("Cable Torso Rotation and Russian Twist map to Obliques", () => {
    for (const name of ["Cable Torso Rotation", "Russian Twist", "Landmine Rotation", "Seated Torso Rotation"]) {
      const s = run([log("x", 1, name, 12, 40)]);
      expect(s.needsMapping, name).toEqual([]);
      expect(s.statsByGroup.obliques.hasAnyData, name).toBe(true);
    }
  });
});

describe("5) side plank spellings, and reps or seconds with no volume or bodyweight credit", () => {
  it("every spelling resolves to the existing Side Plank (obliques primary, consistency-only)", () => {
    for (const n of ["Bent Knee Side Plank", "Bent-Knee Side Plank", "Side Plank Hip Abduction", "Bent Knee Side Plank with Hip Abduction", "Side Plank with Leg Lift", "Side Plank Leg Raise", "Side Plank"]) {
      expect(canonicalExerciseKey(n), n).toBe("side plank");
    }
    const m = lookupExerciseMapping("Bent Knee Side Plank")!;
    expect(m.muscles.filter((x) => x.weight >= 1).map((x) => x.group)).toEqual(["obliques"]);
    expect(m.scoring.method).toBe("volumeOnly");
  });

  it("takes seconds or reps, with no volume credit and no bodyweight credit either way", () => {
    const seconds = log("a", 1, "Bent Knee Side Plank", 0, 0, { timed: true, sets: [{ reps: 0, weight: 0, durationSec: 30 }, { reps: 0, weight: 0, durationSec: 30 }] });
    const reps = log("b", 1, "Bent Knee Side Plank", 12, 0);
    for (const e of [seconds, reps, { ...seconds, bodyweight: true }, { ...reps, bodyweight: true }]) {
      const s = workoutSummary([e], { bodyweightLb: 205 });
      expect(s.totalVolume).toBe(0);
      expect(s.bodyweightVolume).toBe(0);
      expect(s.loadedVolume).toBe(0);
    }
    expect(run([reps, { ...reps, id: "c", dateKey: shiftDateKey(T, 4) }]).statsByGroup.obliques.hasAnyData).toBe(true);
    expect(run([seconds]).statsByGroup.obliques.hasAnyData).toBe(true);
  });
});

describe("6) straight-arm pulldown and cable pullover", () => {
  it("resolves every spelling to one lift with lats primary on the same stack pulldown standard as the other cable lat lifts", () => {
    for (const n of ["Straight Arm Pulldown", "Straight-Arm Pulldown", "Cable Pullover", "Lat Pullover"]) {
      expect(canonicalExerciseKey(n), n).toBe("straight arm pulldown");
    }
    const m = lookupExerciseMapping("Cable Pullover")!;
    expect(m.muscles.filter((x) => x.weight >= 1).map((x) => x.group)).toEqual(["lats"]);
    expect(m.loadBasis).toBe("stack");
    expect(standardForMapping(m)).toEqual(standardForMapping(lookupExerciseMapping("Lat Pulldown")!));
    const s = run([14, 9, 4].map((a, i) => log(`s${i}`, a, "Straight-Arm Pulldown", 12, 60))).statsByGroup.lats;
    expect(s.hasAnyData).toBe(true);
    expect(s.scoringBasis).toBe("load");
  });
});
