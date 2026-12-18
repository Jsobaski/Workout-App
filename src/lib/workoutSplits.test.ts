// The two split groups behind "Choose Today's Workout".
import { describe, expect, it } from "vitest";
import { DEFAULT_SPLIT_GROUP, WORKOUT_SPLIT_GROUPS, lastCompletedDayIndex, nextSplitDay, restrictToSplitDay, splitGroup } from "./workoutSplits";
import { canonicalExerciseKey, lookupExerciseMapping } from "./exerciseMuscleMap";
import { emptyExerciseSettings, resolveExerciseConfig } from "./exerciseSettings";
import { computeMuscleEngine } from "./muscleEngine";
import { freshDatabase, workout } from "./dbTestHelper";
import { MuscleGroupId } from "./muscleTaxonomy";

const GOLF = {
  "Speed 1 — Pull + Rotation": ["Lat Pulldown", "Cable Row", "Rear Delt Machine", "Cable Face Pulls", "Half-Kneeling Pallof Press", "Standing Cable Woodchopper (Low-to-High)", "Single Arm Biceps Curl Machine", "Reverse Curl", "Wrist Curl", "Side Plank", "Captain's Chair Knee Raises"],
  "Speed 2 — Lower A (Hinge/Squat)": ["Trap Bar Deadlift", "Goblet Squat", "Lying Leg Curl", "Back Extension", "Side Plank"],
  "Speed 3 — Push": ["Incline Chest Press Machine", "Chest Press Machine", "Lateral Raise Machine", "Tricep Extension Machine", "Wrist Curl", "Captain's Chair Knee Raises"],
  "Speed 4 — Lower B (Power/Rotation)": ["Leg Press", "Glute Press Machine", "Hip Abduction Machine", "Hip Adduction Machine", "Standing Cable Woodchopper (Low-to-High)", "Landmine Rotational Press"],
};
const STRENGTH = {
  "Strength 1 — Push": ["DB Bench Press", "Incline DB Press", "DB Shoulder Press", "Lateral Raise Machine", "Tricep Pushdown", "DB Overhead Tricep Extension"],
  "Strength 2 — Legs A (quad focus)": ["Back Squat", "Leg Press", "Leg Extension", "Standing Calf Raise", "Captain's Chair Knee Raises"],
  "Strength 3 — Pull": ["Lat Pulldown", "Cable Row", "Rear Delt Machine", "Cable Face Pulls", "DB Bicep Curl", "Hammer Curl", "Reverse Curl"],
  "Strength 4 — Legs B (hinge focus)": ["Trap Bar Deadlift", "DB Romanian Deadlift", "Lying Leg Curl", "DB Bulgarian Split Squat", "Back Extension", "Standing Calf Raise"],
};
const asRecord = (id: string) => Object.fromEntries(splitGroup(id).days.map((d) => [d.label, d.exercises.map((e) => e.name)]));

describe("the two groups", () => {
  it("are Golf Speed and Strength, four days each, in rotation order, with exactly the listed exercises", () => {
    expect(WORKOUT_SPLIT_GROUPS.map((g) => [g.id, g.label, g.days.length])).toEqual([["golf", "Golf Speed", 4], ["strength", "Strength", 4]]);
    expect(asRecord("golf")).toEqual(GOLF);
    expect(asRecord("strength")).toEqual(STRENGTH);
    expect(Object.keys(asRecord("golf"))).toEqual(Object.keys(GOLF)); // order
  });

  it("switching the toggle replaces the day tabs and the exercise lists", () => {
    const golf = splitGroup("golf");
    const strength = splitGroup("strength");
    expect(golf.days.map((d) => d.label)).not.toEqual(strength.days.map((d) => d.label));
    expect(golf.days[0].exercises.map((e) => e.name)).not.toEqual(strength.days[0].exercises.map((e) => e.name));
    expect(new Set([...golf.days, ...strength.days].map((d) => d.id)).size).toBe(8); // no shared day ids
  });

  it("carry no hard-coded weights or reps", () => {
    const text = JSON.stringify(WORKOUT_SPLIT_GROUPS);
    expect(text).not.toMatch(/suggestedWeight|weightHint|reps/);
  });
});

describe("every listed exercise resolves to the library", () => {
  const names = Array.from(new Set(WORKOUT_SPLIT_GROUPS.flatMap((g) => g.days.flatMap((d) => d.exercises.map((e) => e.name)))));

  it("has a library entry for each name, and none ends up under Needs mapping", () => {
    expect(names.length).toBeGreaterThan(30);
    for (const name of names) {
      expect(canonicalExerciseKey(name), name).not.toBeNull();
      expect(lookupExerciseMapping(name), name).not.toBeNull();
      expect(resolveExerciseConfig(name), name).not.toBeNull();
    }
    const entries = names.map((n, i) => ({ ...workout(`w${i}`, "2026-12-10", n), muscleGroups: [] as string[] }));
    expect(computeMuscleEngine(entries, 205, "2026-12-12").needsMapping).toEqual([]);
  });
});

describe("push and pull never share a Strength day", () => {
  const PUSH: MuscleGroupId[] = ["upperChest", "midLowerChest", "triceps", "frontDelts"];
  const PULL: MuscleGroupId[] = ["lats", "upperBack", "biceps"];
  const primaries = (name: string) => lookupExerciseMapping(name)!.muscles.filter((m) => m.weight >= 1).map((m) => m.group);

  it("each Strength day has push work or pull work, not both", () => {
    for (const day of splitGroup("strength").days) {
      const groups = day.exercises.flatMap((e) => primaries(e.name));
      const push = groups.some((g) => PUSH.includes(g));
      const pull = groups.some((g) => PULL.includes(g));
      expect(push && pull, day.label).toBe(false);
    }
    const [one, , three] = splitGroup("strength").days;
    expect(one.exercises.flatMap((e) => primaries(e.name)).some((g) => PULL.includes(g))).toBe(false);
    expect(three.exercises.flatMap((e) => primaries(e.name)).some((g) => PUSH.includes(g))).toBe(false);
  });
});

describe("the remembered choice", () => {
  it("defaults to Strength, persists across reloads, and ignores a bad stored value", async () => {
    expect(DEFAULT_SPLIT_GROUP).toBe("strength");
    const first = await freshDatabase();
    expect(await first.db.getSplitGroup()).toBe("strength");
    await first.db.saveSplitGroup("golf");
    expect(await first.db.getSplitGroup()).toBe("golf");
    await first.db.saveSplitGroup("strength");
    expect(await first.db.getSplitGroup()).toBe("strength");
    expect(splitGroup("nonsense").id).toBe("strength");
    expect(splitGroup(undefined).id).toBe("strength");
  });

  it("changes nothing about logged workouts, history or scores", async () => {
    const { db } = await freshDatabase();
    await db.saveWorkoutEntry({ timestamp: Date.parse("2026-12-10T12:00:00"), dateKey: "2026-12-10", exerciseName: "Back Squat", muscleGroups: [], sets: [{ reps: 5, weight: 225 }] });
    const before = await db.listAllWorkoutEntries();
    const scoreBefore = computeMuscleEngine(before, 205, "2026-12-12").statsByGroup.quads.effective;
    await db.saveSplitGroup("golf");
    await db.saveSplitGroup("strength");
    const after = await db.listAllWorkoutEntries();
    expect(after).toEqual(before);
    expect(computeMuscleEngine(after, 205, "2026-12-12").statsByGroup.quads.effective).toBe(scoreBefore);
    expect((await db.getExerciseSettings()).overrides).toEqual({});
  });
});

describe("last time resolves through the aliases the scoring uses", () => {
  it("a session logged under a brand-specific name is the last time for its library entry, for every exercise in both groups", async () => {
    const { db } = await freshDatabase();
    await db.saveWorkoutEntry({ timestamp: Date.parse("2026-12-01T12:00:00"), dateKey: "2026-12-01", exerciseName: "Nautilus Leverage Chest press", muscleGroups: [], sets: [{ reps: 10, weight: 90 }] });
    await db.saveWorkoutEntry({ timestamp: Date.parse("2026-12-03T12:00:00"), dateKey: "2026-12-03", exerciseName: "Nautilus Impact Bicep Curl", muscleGroups: [], sets: [{ reps: 12, weight: 50 }] });
    expect((await db.findLastWorkoutEntryForExercise("Chest Press Machine"))!.exerciseName).toBe("Nautilus Leverage Chest press");
    expect((await db.findLastWorkoutEntryForExercise("Nautilus Leverage Chest press"))!.sets[0].weight).toBe(90);
    expect(await db.findLastWorkoutEntryForExercise("Incline Chest Press Machine")).toBeNull(); // a different lift
    // every split exercise: a session logged under any of its aliases is found by the library name
    const aliasOf: Record<string, string> = { "Cable Row": "Seated Cable Row", "Standing Calf Raise": "Standing Calf Raise", "Tricep Pushdown": "Cable Tricep Pushdown", "Half-Kneeling Pallof Press": "Pallof Press" };
    for (const [library, alias] of Object.entries(aliasOf)) {
      const f = await freshDatabase();
      expect(canonicalExerciseKey(alias)).toBe(canonicalExerciseKey(library));
      await f.db.saveWorkoutEntry({ timestamp: Date.parse("2026-12-05T12:00:00"), dateKey: "2026-12-05", exerciseName: alias, muscleGroups: [], sets: [{ reps: 8, weight: 40 }] });
      expect((await f.db.findLastWorkoutEntryForExercise(library))?.exerciseName, library).toBe(alias);
    }
  });
});

describe("the suggestion stays within the active group", () => {
  const log = (dateKey: string, exerciseName: string) => ({ dateKey, exerciseName });

  it("advances to the day after the most recently completed day of that group", () => {
    const strength = splitGroup("strength");
    const golf = splitGroup("golf");
    expect(nextSplitDay(strength, []).id).toBe("strength1");
    const pushDay = ["DB Bench Press", "Incline DB Press", "DB Shoulder Press"].map((n) => log("2026-12-08", n));
    expect(nextSplitDay(strength, pushDay).id).toBe("strength2");
    const legs = ["Trap Bar Deadlift", "DB Romanian Deadlift", "Lying Leg Curl"].map((n) => log("2026-12-09", n));
    expect(nextSplitDay(strength, [...pushDay, ...legs]).id).toBe("strength1"); // after the last day it wraps
    // shared exercises don't confuse it: Lat Pulldown + Cable Row are in both groups, the rest of the day decides
    const speedPull = ["Lat Pulldown", "Cable Row", "Rear Delt Machine", "Half-Kneeling Pallof Press", "Single Arm Biceps Curl Machine"].map((n) => log("2026-12-10", n));
    expect(lastCompletedDayIndex(golf, speedPull)).toBe(0);
    expect(nextSplitDay(golf, speedPull).id).toBe("golf2");
    const strengthPull = ["Lat Pulldown", "Cable Row", "DB Bicep Curl", "Hammer Curl"].map((n) => log("2026-12-10", n));
    expect(nextSplitDay(strength, strengthPull).id).toBe("strength4");
  });

  it("only the active group's history decides, and aliased names count", () => {
    const golf = splitGroup("golf");
    const strengthOnly = ["DB Bench Press", "Back Squat"].map((n) => log("2026-12-08", n));
    expect(nextSplitDay(golf, strengthOnly).id).toBe("golf1"); // nothing from the golf days: start the rotation
    expect(nextSplitDay(golf, [log("2026-12-08", "Nautilus Leverage Chest press"), log("2026-12-08", "Nautilus Impact Tricep Extension")]).id).toBe("golf4");
  });

  it("limits what is suggested to the day's exercises, matching through aliases", () => {
    const day = splitGroup("strength").days[2];
    const suggested = [{ name: "Lat Pulldown" }, { name: "Seated Cable Row" }, { name: "Back Squat" }, { name: "DB Bench Press" }, { name: "Hammer Curl" }];
    expect(restrictToSplitDay(suggested, day).map((e) => e.name)).toEqual(["Lat Pulldown", "Seated Cable Row", "Hammer Curl"]);
    expect(restrictToSplitDay([{ name: "Back Squat" }], day)).toEqual([]);
  });
});

describe("restrictions stay exactly as the user set them", () => {
  it("the split code never adds or removes a restriction: badges come from settings alone", () => {
    for (const day of WORKOUT_SPLIT_GROUPS.flatMap((g) => g.days)) {
      for (const e of day.exercises) expect(resolveExerciseConfig(e.name, emptyExerciseSettings())!.restricted, e.name).toBe(false);
    }
    const restricted = { ...emptyExerciseSettings(), overrides: { "db bulgarian split squat": { restricted: true, onlyThisExercise: true, restrictionNote: "Self-restricted" } } };
    expect(resolveExerciseConfig("DB Bulgarian Split Squat", restricted)!.restricted).toBe(true);
    expect(resolveExerciseConfig("Back Squat", restricted)!.restricted).toBe(false);
  });
});
