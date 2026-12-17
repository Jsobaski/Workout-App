// Suggest Today's Workout: the plan is built from the user's own last sessions, includes every unrestricted exercise of the day,
// shows timed exercises in seconds, and never claims there is no history when there is.
import { describe, expect, it } from "vitest";
import { HISTORY_LOOKBACK_DAYS, MAX_STRENGTH_REPS, describeSuggested, planSplitDay, stripNoHistoryClaims, suggestedToEntryFields } from "./daySuggestion";
import { WORKOUT_SPLIT_GROUPS, splitGroup } from "./workoutSplits";
import { emptyExerciseSettings } from "./exerciseSettings";
import { shiftDateKey } from "./date";
import { SetEntry, WorkoutEntry } from "./types";

const TODAY = "2026-12-17";
const entry = (id: string, ago: number, name: string, sets: SetEntry[], extra: Partial<WorkoutEntry> = {}): WorkoutEntry => {
  const dateKey = shiftDateKey(TODAY, -ago);
  return { id, dateKey, timestamp: Date.parse(`${dateKey}T12:00:00`), exerciseName: name, muscleGroups: [], sets, ...extra };
};
const x = (n: number, reps: number, weight: number): SetEntry[] => Array.from({ length: n }, () => ({ reps, weight }));
const plan = (dayLabel: string, entries: WorkoutEntry[], settings = emptyExerciseSettings()) => {
  const day = WORKOUT_SPLIT_GROUPS.flatMap((g) => g.days).find((d) => d.label.startsWith(dayLabel))!;
  return planSplitDay({ day, entries, settings, today: TODAY });
};
const ex = (p: ReturnType<typeof plan>, name: string) => p.exercises.find((e) => e.name === name)!;

describe("1) history window", () => {
  it("an exercise last done 8+ days ago starts from that session (through the aliases), not from a guess", () => {
    const p = plan("Strength 1", [entry("a", 14, "DB Bench Press", x(3, 10, 50)), entry("b", 19, "Nautilus Leverage Chest press", x(3, 10, 90))]);
    const bench = ex(p, "DB Bench Press");
    expect(bench.weight).toBeGreaterThanOrEqual(50);
    expect(bench.weight).toBeLessThanOrEqual(55);
    expect(bench.reasoning).toContain("Last time");
    const viaAlias = plan("Speed 3", [entry("b", 19, "Nautilus Leverage Chest press", x(3, 10, 90))]);
    expect(ex(viaAlias, "Chest Press Machine").weight).toBeGreaterThanOrEqual(90); // 19 days ago, logged under a brand name
  });

  it("looks back up to 120 days; older than that is said plainly and leaves the weight to the user", () => {
    const within = plan("Strength 1", [entry("a", HISTORY_LOOKBACK_DAYS - 1, "DB Bench Press", x(3, 8, 45))]);
    expect(ex(within, "DB Bench Press").weight).toBeGreaterThan(0); // still has a starting point (eased back: see the layoff tests)
    expect(ex(within, "DB Bench Press").weight).toBeLessThanOrEqual(45);
    expect(ex(within, "DB Bench Press").reasoning).toContain("Last time");
    const outside = plan("Strength 1", [entry("a", HISTORY_LOOKBACK_DAYS + 5, "DB Bench Press", x(3, 8, 45))]);
    const bench = ex(outside, "DB Bench Press");
    expect(bench.weight).toBe(0);
    expect(bench.reasoning).toContain(`${HISTORY_LOOKBACK_DAYS} days ago or more`);
    expect(bench.reasoning).not.toMatch(/not logged yet/i);
    const never = ex(plan("Strength 1", []), "DB Bench Press");
    expect(never.weight).toBe(0);
    expect(never.reasoning).toContain("Not logged yet");
  });
});

describe("2) weights follow history", () => {
  it("repeats the weight when the sets didn't all reach the target, and adds the smallest step when they did", () => {
    const short = ex(plan("Strength 1", [entry("a", 10, "DB Bench Press", [{ reps: 10, weight: 50 }, { reps: 9, weight: 50 }, { reps: 8, weight: 50 }])]), "DB Bench Press");
    expect(short.weight).toBe(50);
    const hit = ex(plan("Strength 1", [entry("a", 10, "DB Bench Press", x(3, 12, 50))]), "DB Bench Press");
    expect(hit.weight).toBeGreaterThan(50);
    expect(hit.weight).toBeLessThanOrEqual(55);
    expect(hit.reps).toBeLessThanOrEqual(MAX_STRENGTH_REPS);
  });

  it("never exceeds 12 reps on a strength lift: a session that already reached the cap goes up in weight instead", () => {
    const fifteen = ex(plan("Strength 2", [entry("a", 10, "Leg Extension", x(3, 15, 90))]), "Leg Extension");
    expect(fifteen.reps).toBeLessThanOrEqual(MAX_STRENGTH_REPS);
    expect(fifteen.weight).toBeGreaterThan(90);
    for (const day of WORKOUT_SPLIT_GROUPS.flatMap((g) => g.days)) {
      const entries = day.exercises.map((e, i) => entry(`e${i}`, 14, e.name, x(3, 20, 40)));
      for (const e of planSplitDay({ day, entries, today: TODAY }).exercises) {
        if (!e.timed && !e.bodyweight) expect(e.reps, `${day.label} ${e.name}`).toBeLessThanOrEqual(MAX_STRENGTH_REPS);
      }
    }
  });

  it("a long layoff eases the weight back and never raises it", () => {
    const back = ex(plan("Strength 2", [entry("a", 100, "Back Squat", x(3, 8, 225))]), "Back Squat");
    expect(back.weight).toBeLessThan(225);
    expect(back.weight).toBeGreaterThanOrEqual(200);
  });

  it("never derives a weight from bodyweight or demographics: with no history the weight is left blank", () => {
    const blank = ex(plan("Strength 2", []), "Back Squat");
    expect(blank.weight).toBe(0);
    expect(blank.reasoning).not.toMatch(/body ?weight|your weight of/i);
  });
});

describe("3) the full day list", () => {
  const days = WORKOUT_SPLIT_GROUPS.flatMap((g) => g.days);

  it("includes every exercise of every day, with or without history", () => {
    for (const day of days) {
      const names = day.exercises.map((e) => e.name);
      expect(planSplitDay({ day, entries: [], today: TODAY }).exercises.map((e) => e.name), day.label).toEqual(names);
      const some = [entry("a", 40, names[0], x(3, 8, 50))];
      expect(planSplitDay({ day, entries: some, today: TODAY }).exercises.map((e) => e.name), day.label).toEqual(names);
    }
  });

  it("leaves out only what the user restricted in settings, and nothing else", () => {
    const settings = { ...emptyExerciseSettings(), overrides: { "db overhead tricep extension": { restricted: true, onlyThisExercise: true } } };
    const day = splitGroup("strength").days[0];
    const p = planSplitDay({ day, entries: [], settings, today: TODAY });
    expect(p.skippedRestricted).toEqual(["DB Overhead Tricep Extension"]);
    expect(p.exercises.map((e) => e.name)).toEqual(day.exercises.map((e) => e.name).filter((n) => n !== "DB Overhead Tricep Extension"));
    expect(planSplitDay({ day, entries: [], today: TODAY }).skippedRestricted).toEqual([]); // nothing restricted by default
  });
});

describe("4) timed exercises", () => {
  const plank = [entry("a", 12, "Side Plank", [{ reps: 0, weight: 0, durationSec: 35 }, { reps: 0, weight: 0, durationSec: 35 }, { reps: 0, weight: 0, durationSec: 30 }], { timed: true })];

  it("shows seconds, starts from the last logged duration, and never mentions reps", () => {
    const side = ex(plan("Speed 2", plank), "Side Plank");
    expect(side.timed).toBe(true);
    expect(side.sets).toBe(3);
    expect(side.durationSec).toBe(35);
    expect(describeSuggested(side)).toBe("3 x 35 s");
    expect(`${describeSuggested(side)} ${side.reasoning}`).not.toMatch(/reps?\b/i);
  });

  it("a hold with no history is suggested in seconds too, never reps", () => {
    const side = ex(plan("Speed 2", []), "Side Plank");
    expect(side.timed).toBe(true);
    expect(describeSuggested(side)).toMatch(/^3 x \d+ s$/);
    expect(side.reps).toBe(0);
  });

  it("is added to the workout as a timed entry in seconds, never as reps", () => {
    const side = ex(plan("Speed 2", plank), "Side Plank");
    const fields = suggestedToEntryFields(side);
    expect(fields.timed).toBe(true);
    expect(fields.sets).toEqual([{ reps: 0, weight: 0, durationSec: 35 }, { reps: 0, weight: 0, durationSec: 35 }, { reps: 0, weight: 0, durationSec: 35 }]);
    expect(suggestedToEntryFields({ name: "DB Bench Press", sets: 2, reps: 8, weight: 50, reasoning: "" })).toEqual({ sets: [{ reps: 8, weight: 50 }, { reps: 8, weight: 50 }] });
  });
});

describe("5) no claims that there is no history when there is", () => {
  it("strips such sentences when history exists, and keeps the rest", () => {
    const text = "Pull-focused session. There is no history for Side Plank, so reps=30 to represent seconds. Weights come from your bodyweight. Keep rest short.";
    const cleaned = stripNoHistoryClaims(text, true);
    expect(cleaned).toBe("Pull-focused session. Keep rest short.");
    expect(stripNoHistoryClaims(text, false)).toBe(text);
  });

  it("the plan's own wording says what was logged, never that nothing was", () => {
    const p = plan("Strength 3", [entry("a", 20, "Lat Pulldown", x(3, 10, 100)), entry("b", 25, "Hammer Curl", x(3, 10, 30))]);
    for (const name of ["Lat Pulldown", "Hammer Curl"]) {
      const e = ex(p, name);
      expect(e.reasoning).toMatch(/^Last time \(/);
      expect(e.reasoning).not.toMatch(/no history|never|not logged|bodyweight/i);
    }
  });
});
