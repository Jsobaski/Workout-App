// The export's scoring text must say what the engine does: one lift term (the best primary lift, or the capped secondary
// credit only when no lift gives primary credit) plus the consistency bonus. Secondary credit is never added to a primary lift.
import { describe, expect, it } from "vitest";
import { computeMuscleEngine } from "./muscleEngine";
import { compareSnapshots } from "./muscleComparison";
import { formatMuscleSummaryText } from "./muscleShareText";
import { MUSCLE_GROUPS } from "./muscleTaxonomy";
import { SECONDARY_ONLY_CAP } from "./muscleScoreConfig";
import { shiftDateKey } from "./date";
import { WorkoutEntry } from "./types";

const TODAY = "2026-11-30";
const log = (id: string, ago: number, name: string, reps: number, weight: number, extra: Partial<WorkoutEntry> = {}): WorkoutEntry => {
  const dateKey = shiftDateKey(TODAY, -ago);
  return { id, dateKey, timestamp: Date.parse(`${dateKey}T12:00:00`), exerciseName: name, muscleGroups: [], sets: [1, 2, 3].map(() => ({ reps, weight })), ...extra };
};

/** A realistic six-week block at 205 lb: squat, hinge, press, pull, arms, legs, back and trap work, plus planks. */
function realisticBlock(): WorkoutEntry[] {
  const lifts: [string, number, number, number][] = [
    ["Back Squat", 5, 205, 3], ["Trap Bar Deadlift", 5, 245, 7], ["Bench Press", 8, 165, 2], ["Lat Pulldown", 10, 120, 3],
    ["Cable Row", 10, 110, 5], ["DB Bicep Curl", 10, 30, 4], ["Tricep Pushdown", 12, 60, 4], ["Leg Press", 10, 360, 6],
    ["Hip Thrust", 10, 205, 8], ["Back Extension", 10, 100, 9], ["DB Shrugs", 12, 50, 10], ["Cable Face Pulls", 12, 40, 11],
    ["Lateral Raise", 12, 20, 12], ["Overhead Press", 8, 105, 13], ["Cable Torso Rotation", 12, 40, 1], ["Calf Raise", 15, 90, 2],
    ["Wrist Curl (Palms Up)", 15, 25, 5],
  ];
  const out: WorkoutEntry[] = [];
  let i = 0;
  for (const [name, reps, weight, offset] of lifts) for (let wk = 0; wk < 6; wk++) out.push(log(`x${i++}`, wk * 7 + (offset % 7), name, reps, weight));
  for (let wk = 0; wk < 6; wk++) out.push(log(`p${i++}`, wk * 7 + 2, "Plank", 0, 0, { timed: true, sets: [{ reps: 0, weight: 0, durationSec: 60 }] }));
  return out;
}

const exportFor = (entries: WorkoutEntry[], bw = 205) => {
  const result = computeMuscleEngine(entries, bw, TODAY);
  const text = formatMuscleSummaryText({
    asOfDateKey: TODAY, bodyweightLb: bw, result,
    deltaByGroup: compareSnapshots(computeMuscleEngine([], bw, TODAY).statsByGroup, result.statsByGroup), entries,
  });
  return { result, lines: text.split("\n"), text };
};
const blockFor = (lines: string[], label: string) => {
  const start = lines.findIndex((l) => l.startsWith(`- ${label}:`));
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith("- ") || l === "");
  return lines.slice(start, start + 1 + (end === -1 ? rest.length : end));
};

describe("the Scoring rules text matches the engine", () => {
  const { text } = exportFor(realisticBlock());

  it("says the score is the best primary lift, or capped secondary credit only when no lift gives primary credit, plus consistency", () => {
    expect(text).toContain("a muscle's score is its best primary lift (secondary credit is never added to it)");
    expect(text).toContain(`only when the muscle has no lift giving primary credit, the capped secondary credit (max ${SECONDARY_ONLY_CAP})`);
    expect(text).toContain("plus a consistency bonus");
    expect(text).not.toContain("plus capped secondary credit");
  });
});

describe("the printed arithmetic terms sum to the printed total", () => {
  const { result, lines } = exportFor(realisticBlock());

  it("holds for every muscle with data (to within rounding), and never prints a counted secondary beside a primary term", () => {
    let checked = 0;
    for (const g of MUSCLE_GROUPS) {
      if (!result.statsByGroup[g.id].hasAnyData) continue;
      const line = blockFor(lines, g.label).find((l) => l.startsWith("    = "));
      expect(line, g.label).toBeDefined();
      const m = line!.match(/^ {4}= (.+?) = ([\d.]+)(?:[ ;]|$)/)!;
      expect(m, `${g.label}: ${line}`).not.toBeNull();
      const terms = m[1].split(" + ").map((t) => ({ kind: t.split(" ")[0], value: Number(t.match(/^\w+ ([\d.]+)/)![1]) }));
      const sum = terms.reduce((a, t) => a + t.value, 0);
      expect(Math.abs(sum - Number(m[2])), `${g.label}: ${line}`).toBeLessThanOrEqual(0.15 + 1e-9);
      expect(terms.filter((t) => t.kind !== "consistency")).toHaveLength(1); // exactly one lift term: primary OR secondary, never both
      checked++;
    }
    expect(checked).toBeGreaterThanOrEqual(12);
  });

  it("matches the engine: base + consistency is the raw sum, and base is the larger of primary and capped secondary", () => {
    for (const g of MUSCLE_GROUPS) {
      const a = result.statsByGroup[g.id].arithmetic;
      if (!a) continue;
      expect(a.rawSum, g.label).toBeCloseTo(a.base.value + a.consistency.points, 9);
      expect(a.base.value, g.label).toBeCloseTo(Math.max(a.primary.peak, a.secondary.credited), 9);
      expect(a.base.source, g.label).toBe(a.secondary.credited > a.primary.peak ? "secondary" : "primary");
    }
  });

  it("with a primary lift the secondary is noted as not counted; with none it is printed as the base term", () => {
    const biceps = blockFor(lines, "Biceps").find((l) => l.startsWith("    = "))!;
    expect(biceps).toMatch(/^ {4}= primary [\d.]+ \(DB Bicep Curl\) \+ consistency/);
    expect(biceps).toContain("[secondary not counted (not higher than the primary term): Cable Row");
    const helpersOnly = exportFor([...[26, 22, 18, 14, 10, 6, 2].map((a, i) => log(`h${i}`, a, "Cable Face Pulls", 12, 40))]);
    const traps = blockFor(helpersOnly.lines, "Traps").find((l) => l.startsWith("    = "))!;
    expect(traps).toMatch(/^ {4}= secondary [\d.]+ \(base, since no lift gives primary credit: best Cable Face Pulls/);
    expect(traps).not.toContain("secondary not counted");
  });
});

describe("the per-lift breakdown labels secondary lifts that aren't counted", () => {
  const { lines } = exportFor(realisticBlock());

  it("labels a secondary lift '(secondary, not counted)' when a primary lift gives more credit", () => {
    const biceps = blockFor(lines, "Biceps");
    expect(biceps.find((l) => l.includes("· DB Bicep Curl"))).toContain("(primary)");
    expect(biceps.find((l) => l.includes("· Cable Row"))).toContain("(secondary, not counted)");
    expect(biceps.find((l) => l.includes("· Lat Pulldown"))).toContain("(secondary, not counted)");
    expect(blockFor(lines, "Lats").find((l) => l.includes("· Cable Row"))).toContain("(secondary, not counted)");
  });

  it("the secondary lift that IS the base term is labelled plainly, and the others are not counted", () => {
    const { lines: l } = exportFor([
      ...[26, 22, 18, 14, 10, 6, 2].map((a, i) => log(`f${i}`, a, "Cable Face Pulls", 12, 40)),
      ...[25, 18, 11, 4].map((a, i) => log(`d${i}`, a, "Trap Bar Deadlift", 5, 245)),
    ]);
    const traps = blockFor(l, "Traps");
    const liftLines = traps.filter((x) => x.includes("lb e1RM"));
    const counted = liftLines.filter((x) => x.includes("(secondary") && !x.includes("not counted"));
    expect(counted).toHaveLength(1);
    expect(liftLines.filter((x) => x.includes("secondary, not counted")).length).toBeGreaterThanOrEqual(1);
  });
});
