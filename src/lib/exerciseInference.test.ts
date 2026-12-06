// Cable Torso Rotation, Tibialis Raise (no muscle credit), automatic mapping from keywords, and the optional
// "No muscle credit" setting.
import { describe, expect, it } from "vitest";
import { canonicalExerciseKey, lookupExerciseMapping } from "./exerciseMuscleMap";
import { inferMappingFromName } from "./exerciseInference";
import { autoMappedExercises, emptyExerciseSettings, normalizeExerciseSettings, resolveExerciseConfig } from "./exerciseSettings";
import { standardForMapping } from "./standards";
import { computeMuscleEngine } from "./muscleEngine";
import { compareSnapshots } from "./muscleComparison";
import { formatMuscleSummaryText } from "./muscleShareText";
import { entryVolume } from "./aggregate";
import { MUSCLE_GROUPS } from "./muscleTaxonomy";
import { shiftDateKey } from "./date";
import { WorkoutEntry } from "./types";
import { freshDatabase } from "./dbTestHelper";

const ASOF = "2026-11-30";
const log = (id: string, ago: number, name: string, reps: number, weight: number, extra: Partial<WorkoutEntry> = {}): WorkoutEntry => {
  const dateKey = shiftDateKey(ASOF, -ago);
  return { id, dateKey, timestamp: Date.parse(`${dateKey}T12:00:00`), exerciseName: name, muscleGroups: [], sets: [{ reps, weight }, { reps, weight }, { reps, weight }], ...extra };
};
const run = (entries: WorkoutEntry[], settings = emptyExerciseSettings()) => computeMuscleEngine(entries, 205, ASOF, 10, settings);

describe("Cable Torso Rotation", () => {
  it("is mapped like the Pallof press / woodchopper: obliques primary, abs secondary, consistency-only, stack load", () => {
    const m = lookupExerciseMapping("Cable Torso Rotation")!;
    expect(m.muscles.filter((x) => x.weight >= 1).map((x) => x.group)).toEqual(["obliques"]);
    expect(m.muscles.find((x) => x.group === "abs")!.weight).toBeLessThan(1);
    expect(m.scoring.method).toBe("volumeOnly");
    expect(standardForMapping(m)).toBeNull(); // no strength table invented
    expect(m.loadBasis).toBe("stack");
    expect(m.bodyweightFraction).toBe(0);
    expect(m.patterns).toEqual(lookupExerciseMapping("Cable Woodchop")!.patterns);
  });

  it("resolves its aliases", () => {
    for (const name of ["Cable Torso Rotation", "Torso Rotation", "Cable Rotation", "Cable Twist", "cable twist"]) {
      expect(canonicalExerciseKey(name), name).toBe("cable torso rotation");
    }
  });

  it("does not double the volume for two sides, and is no longer under Needs mapping", () => {
    expect(resolveExerciseConfig("Cable Torso Rotation")!.sides).toBe(1);
    expect(entryVolume(log("a", 1, "Cable Torso Rotation", 10, 50))).toBe(3 * 10 * 50);
    expect(run([log("a", 1, "Cable Torso Rotation", 10, 50)]).needsMapping).toEqual([]);
  });
});

describe("Tibialis Raise: no muscle credit, never Calves", () => {
  it("the muscle model has no tibialis / shin region, so it gets an explicit no-credit state instead of a new muscle", () => {
    expect(MUSCLE_GROUPS.some((g) => /tibialis|shin/i.test(g.id + g.label))).toBe(false);
    const m = lookupExerciseMapping("Tibialis Raises")!;
    expect(m.muscles).toEqual([]);
    expect(m.muscles.some((x) => x.group === "calves")).toBe(false);
  });

  it("resolves its aliases", () => {
    for (const name of ["Tibialis Raises", "Tibialis Raise", "Tib Raise", "Tib Raises", "tibialis raise"]) {
      expect(canonicalExerciseKey(name), name).toBe("tibialis raise");
    }
  });

  it("stops appearing under Needs mapping", () => {
    expect(run([log("t", 2, "Tibialis Raises", 15, 0)]).needsMapping).toEqual([]);
  });

  it("logging it leaves Calves exactly unchanged", () => {
    const calves = [log("c1", 20, "Calf Raise", 15, 60), log("c2", 13, "Calf Raise", 15, 70), log("c3", 6, "Calf Raise", 15, 80)];
    const tib = [log("t1", 12, "Tibialis Raises", 20, 0), log("t2", 5, "Tibialis Raise", 20, 25), log("t3", 1, "Tib Raise", 20, 0, { bodyweight: true })];
    const before = run(calves).statsByGroup.calves;
    const after = run([...calves, ...tib]).statsByGroup.calves;
    for (const field of ["peak", "effective", "peakRaw", "effectiveRaw", "daysStale", "lastTrainedDateKey", "isStale", "provisional"] as const) {
      expect(after[field], field).toEqual(before[field]);
    }
    expect(after.contributingExercises).toEqual(before.contributingExercises);
    // And logging only tibialis gives no muscle any data.
    expect(Object.values(run(tib).statsByGroup).some((s) => s.hasAnyData)).toBe(false);
  });

  it("adds no bodyweight credit, and no volume unless a weight is entered", () => {
    expect(entryVolume(log("a", 1, "Tibialis Raises", 20, 0))).toBe(0);
    expect(entryVolume(log("b", 1, "Tibialis Raises", 20, 0, { bodyweight: true }), { bodyweightLb: 205 })).toBe(0);
    expect(entryVolume(log("c", 1, "Tibialis Raises", 20, 25))).toBe(3 * 20 * 25);
  });
});

describe("unknown names are mapped from keywords by default", () => {
  const cases: [string, string[], string[]][] = [
    // name, primary muscles, any muscle
    ["Landmine Rotation", ["obliques"], ["obliques", "abs"]],
    ["Russian Twist Machine", ["obliques"], ["obliques", "abs"]],
    ["Half Kneeling Cable Chop", ["obliques"], ["obliques", "abs"]],
    ["Standing Pallof Hold", ["obliques"], ["obliques", "abs"]],
    ["Seated Banded Abduction", ["glutes"], ["glutes"]],
    ["Standing Outer Thigh Pulse", ["glutes"], ["glutes"]],
    ["Monster Walks", ["glutes"], ["glutes"]],
    ["Copenhagen Adduction Hold", [], ["glutes"]],
    ["Hollow Hold", ["abs"], ["abs", "obliques"]],
    ["Weighted Crunch Machine", ["abs"], ["abs", "obliques"]],
    ["Donkey Calf Raise Machine", ["calves"], ["calves"]],
  ];
  it.each(cases)("%s", (name, primary, any) => {
    const inferred = inferMappingFromName(name)!;
    expect(inferred, name).not.toBeNull();
    expect(inferred.mapping.muscles.filter((m) => m.weight >= 1).map((m) => m.group)).toEqual(primary);
    expect(inferred.mapping.muscles.map((m) => m.group).sort()).toEqual([...any].sort());
    expect(standardForMapping(inferred.mapping)).toBeNull(); // consistency-only: never an invented strength table
    expect(inferred.mapping.bodyweightFraction).toBe(0);
    // Applied with no dialog and no settings.
    expect(resolveExerciseConfig(name)!.mapping.muscles).toEqual(inferred.mapping.muscles);
    expect(run([log("x", 1, name, 12, 40)]).needsMapping).toEqual([]);
  });

  it("works through the engine: a rotation name earns Obliques, and the muscles show as auto-mapped", () => {
    const s = run([log("a", 1, "Landmine Rotation", 12, 40), log("b", 4, "Landmine Rotation", 12, 40)]).statsByGroup;
    expect(s.obliques.hasAnyData).toBe(true);
    expect(autoMappedExercises(["Landmine Rotation", "Cable Torso Rotation", "Mystery Machine"])).toEqual([
      expect.objectContaining({ name: "Landmine Rotation", muscles: "Obliques, Abs (incidental)" }),
    ]);
  });

  it("does not guess when it can't tell: shoulder 'external rotation' and unknown names stay under Needs mapping", () => {
    for (const name of ["Cable External Rotation", "Shoulder Internal Rotation", "Mystery Machine", "Zottman Whatsit"]) {
      expect(inferMappingFromName(name), name).toBeNull();
      expect(run([log("x", 1, name, 10, 40)]).needsMapping, name).toEqual([name]);
    }
  });

  it("the library still wins over the inference (Hip Abduction Machine keeps its own scoring)", () => {
    expect(resolveExerciseConfig("Hip Abduction Machine")!.mapping.scoring.method).toBe("proxy");
  });
});

describe('the optional "No muscle credit" setting', () => {
  const settingsFor = (...names: string[]) => ({ ...emptyExerciseSettings(), noMuscleCredit: names });

  it("clears an unmapped name from Needs mapping and gives no muscle any score", () => {
    const entries = [log("x", 1, "Mystery Machine", 10, 40)];
    expect(run(entries).needsMapping).toEqual(["Mystery Machine"]);
    const cleared = run(entries, settingsFor("mystery machine"));
    expect(cleared.needsMapping).toEqual([]);
    expect(Object.values(cleared.statsByGroup).some((s) => s.hasAnyData)).toBe(false);
  });

  it("can switch an auto-mapped name off, and a library exercise too", () => {
    const rotation = [log("a", 1, "Landmine Rotation", 12, 40)];
    expect(run(rotation).statsByGroup.obliques.hasAnyData).toBe(true);
    expect(run(rotation, settingsFor("landmine rotation")).statsByGroup.obliques.hasAnyData).toBe(false);
    const torso = [log("b", 1, "Cable Torso Rotation", 12, 40)];
    expect(run(torso, settingsFor("cable torso rotation")).statsByGroup.obliques.hasAnyData).toBe(false);
    expect(run(torso, settingsFor("cable torso rotation")).needsMapping).toEqual([]);
  });

  it("is stored sparsely, normalised, and survives a save and reload", async () => {
    expect(emptyExerciseSettings().noMuscleCredit).toBeUndefined();
    expect(normalizeExerciseSettings({ noMuscleCredit: ["  Mystery Machine ", "mystery machine", 3, ""] }).noMuscleCredit).toEqual(["mystery machine"]);
    const { db } = await freshDatabase();
    await db.saveExerciseSettings(settingsFor("mystery machine"));
    expect((await db.getExerciseSettings()).noMuscleCredit).toEqual(["mystery machine"]);
    await db.saveExerciseSettings(emptyExerciseSettings());
    expect((await db.getExerciseSettings()).noMuscleCredit).toBeUndefined();
  });
});

describe("export: Obliques and Abs arithmetic after Cable Torso Rotation", () => {
  it("prints the full arithmetic for both muscles", () => {
    const entries = [26, 22, 18, 14, 10, 6, 2].map((a, i) => log(`r${i}`, a, "Cable Torso Rotation", 12, 40));
    const result = run(entries);
    const text = formatMuscleSummaryText({
      asOfDateKey: ASOF, bodyweightLb: 205, result,
      deltaByGroup: compareSnapshots(run([]).statsByGroup, result.statsByGroup), entries,
    });
    const lines = text.split("\n");
    const arithmeticFor = (label: string) => lines.slice(lines.findIndex((l) => l.startsWith(`- ${label}`))).find((l) => l.startsWith("    = "))!;
    expect(arithmeticFor("Obliques")).toMatch(/incidental|consistency [\d.]+ \(/);
    expect(arithmeticFor("Obliques")).not.toContain("incidental exposure only"); // primary work: not capped
    expect(arithmeticFor("Abs")).toContain("incidental exposure only, capped at 19.9");
    expect(result.statsByGroup.abs.effective!).toBeLessThanOrEqual(19.9 + 1e-9);
    expect(result.statsByGroup.obliques.effective!).toBeGreaterThan(19.9);
  });
});
