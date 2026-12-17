// "Suggest Today's Workout": the exercises and numbers come from the user's own logs, not from the model. For each exercise of
// the split day (every one that isn't restricted) the starting point is its most recent session within the lookback, found
// through the library aliases, and the weights and reps follow the same progression rules as the rest of the app.
import { SetEntry, SuggestedExercise, WorkoutEntry } from "./types";
import { ExerciseSettingsData, resolveExerciseConfig } from "./exerciseSettings";
import { buildExerciseHistory, summarizeSets } from "./exerciseHistory";
import { fallbackStep, inferIncrement, loggedWeightsForGroup, nextLoggedWeight, suggestNextSets } from "./setSuggestions";
import { inferMuscleGroups } from "./muscleGroups";
import { formatShortDate } from "./date";
import { SplitExercise, WorkoutSplitDay } from "./workoutSplits";
import { daysBetween } from "./muscleScoring";
import { LAYOFF_DAYS } from "./setSuggestions";

/** How far back an exercise's last session is looked up. */
export const HISTORY_LOOKBACK_DAYS = 120;
/** Strength lifts are never suggested above this many reps: past it the weight goes up instead. */
export const MAX_STRENGTH_REPS = 12;
/** Starting point for an exercise with no logged session at all: the weight is left for the user to choose. */
const BLANK_START = { sets: 3, reps: 10 };
/** Holds (planks) with no history are suggested in seconds too, as a short first hold to build on. */
const BLANK_HOLD_SECONDS = 30;
const LOOKS_TIMED = /\b(plank|hold|dead hang)\b/i;

export interface DayPlan {
  exercises: SuggestedExercise[];
  /** Split exercises left out because the user restricted them in settings: the only ones ever left out. */
  skippedRestricted: string[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const fmt = (n: number) => String(Number.isInteger(n) ? n : round2(n));
const copySets = (sets: SetEntry[]): SetEntry[] => sets.map((s) => ({ ...s }));

/**
 * The one place that decides what to do for an exercise today. The "Choose Today's Workout" pre-fill and "Suggest Today's
 * Workout" both use it, so they always agree. It starts from the exercise's most recent session within the lookback (found
 * through the library aliases) and applies the app's progression rule:
 *  - every working set reached the target: add the smallest step; otherwise the same weight (usually one more rep);
 *  - reps never go above MAX_STRENGTH_REPS on a strength lift: a session that already reached it goes up in weight instead;
 *  - LAYOFF_DAYS or more since the last session: weights are eased back to about 90% (rounded to the equipment's step) and
 *    never progress upward;
 *  - HISTORY_LOOKBACK_DAYS or more: no starting point, the weight is left blank.
 * Restrictions are not decided here (the caller does that), so a restricted exercise still pre-fills when it is checked.
 */
export function planExercise(input: { split: SplitExercise; entries: WorkoutEntry[]; settings?: ExerciseSettingsData; today: string }): SuggestedExercise & { setList: SetEntry[] } {
  const { split, entries, settings, today } = input;
  const inWindow = entries.filter((e) => e.dateKey <= today && daysBetween(e.dateKey, today) < HISTORY_LOOKBACK_DAYS);
  const base: Pick<SuggestedExercise, "name" | "muscleGroups"> = { name: split.name, muscleGroups: inferMuscleGroups(split.name) };
  const history = buildExerciseHistory(inWindow, split.name);

  if (!history) {
    // Nothing in the lookback. Say exactly that (and whether it was ever logged), and leave the weight to the user.
    const older = buildExerciseHistory(entries.filter((e) => e.dateKey <= today), split.name);
    const lastOld = older?.sessions[older.sessions.length - 1];
    const timedBlank = !older && LOOKS_TIMED.test(split.name);
    const setList: SetEntry[] = Array.from({ length: BLANK_START.sets }, () =>
      timedBlank ? { reps: 0, weight: 0, durationSec: BLANK_HOLD_SECONDS } : { reps: BLANK_START.reps, weight: 0 }
    );
    return {
      ...base,
      sets: BLANK_START.sets,
      reps: timedBlank ? 0 : BLANK_START.reps,
      weight: 0,
      ...(timedBlank ? { timed: true, durationSec: BLANK_HOLD_SECONDS } : {}),
      bodyweight: timedBlank ? undefined : split.bodyweight || undefined,
      setList,
      reasoning: lastOld
        ? `Last logged ${formatShortDate(lastOld.dateKey)}, ${HISTORY_LOOKBACK_DAYS} days ago or more: pick a starting weight.`
        : "Not logged yet: pick a starting weight and log it so it can be built on.",
    };
  }

  const last = history.sessions[history.sessions.length - 1];
  const daysAgo = Math.max(0, daysBetween(last.dateKey, today));
  const layoff = daysAgo >= LAYOFF_DAYS;
  const lastLabel = `Last time (${formatShortDate(last.dateKey)}): ${summarizeSets(last.sets, last.flags)}.`;

  // Timed: seconds per set, starting from the longest set of the last session. Never reps.
  if (history.metric === "seconds") {
    const durationSec = Math.max(...last.sets.map((s) => s.durationSec ?? 0));
    return {
      ...base,
      sets: last.sets.length,
      reps: 0,
      weight: 0,
      timed: true,
      durationSec,
      setList: last.sets.map(() => ({ reps: 0, weight: 0, durationSec })),
      progression: "Same hold again",
      reasoning: `${lastLabel} Same hold again.`,
    };
  }

  const loggedWeights = loggedWeightsForGroup(entries, split.name, settings);
  const suggestion = suggestNextSets(history, today, { settings, loggedWeights });
  let sets = suggestion ? copySets(suggestion.sets) : copySets(last.sets);
  let reason = suggestion ? suggestion.reason : "Repeat that session";
  const easedBack = suggestion?.kind === "ease-back";
  if (layoff && !easedBack) {
    // Never progress after a layoff, whatever the last session hit.
    sets = copySets(last.sets);
    reason = "Repeat that session";
  }

  if (history.metric === "reps") {
    return { ...base, sets: sets.length, reps: sets[0].reps, weight: 0, bodyweight: true, setList: sets, progression: reason, reasoning: `${lastLabel} ${reason}.` };
  }

  // Strength lift: reps stay at or under the cap.
  if (sets.some((s) => s.reps > MAX_STRENGTH_REPS)) {
    const lastTop = Math.max(...last.sets.map((s) => s.weight));
    const lastWorking = last.sets.filter((s) => s.weight >= lastTop * 0.9);
    const reachedCap = lastWorking.length > 0 && Math.min(...lastWorking.map((s) => s.reps)) >= MAX_STRENGTH_REPS;
    if (reachedCap && !layoff && Math.max(...sets.map((s) => s.weight)) <= lastTop) {
      // The last session already reached the cap on every working set: the weight goes up instead of the reps.
      const next = nextLoggedWeight(history.sessions.flatMap((x) => x.sets.map((s) => s.weight)), lastTop) ?? round2(lastTop + (inferIncrement(loggedWeights) ?? fallbackStep(lastTop)));
      sets = last.sets.map((s) => (s.weight >= lastTop * 0.9 ? { ...s, weight: next, reps: 8 } : { ...s }));
      reason = `Every working set reached ${MAX_STRENGTH_REPS} reps: add ${fmt(next - lastTop)} lb and start back at 8`;
    } else {
      sets = sets.map((s) => (s.reps > MAX_STRENGTH_REPS ? { ...s, reps: MAX_STRENGTH_REPS } : s));
    }
  }

  const top = Math.max(...sets.map((s) => s.weight));
  const working = sets.filter((s) => s.weight >= top * 0.9);
  const note = easedBack ? `Last done ${Math.max(1, Math.round(daysAgo / 7))} weeks ago: weight reduced to ease back in.` : undefined;
  return {
    ...base,
    sets: sets.length,
    reps: working[0]?.reps ?? sets[0].reps,
    weight: top,
    setList: sets,
    progression: reason,
    ...(note ? { note } : {}),
    reasoning: `${lastLabel} ${reason}.${note ? ` ${note}` : ""}`,
  };
}

export function planSplitDay(input: {
  day: WorkoutSplitDay;
  entries: WorkoutEntry[];
  settings?: ExerciseSettingsData;
  today: string;
}): DayPlan {
  const { day, entries, settings, today } = input;
  const exercises: SuggestedExercise[] = [];
  const skippedRestricted: string[] = [];
  for (const split of day.exercises) {
    if (resolveExerciseConfig(split.name, settings)?.restricted) {
      skippedRestricted.push(split.name);
      continue;
    }
    exercises.push(planExercise({ split, entries, settings, today }));
  }
  return { exercises, skippedRestricted };
}

/** Text that claims there is no history (or guesses from bodyweight) is dropped when the plan is built from real sessions. */
const NO_HISTORY_CLAIM = /\b(no|without|lack of|any)\s+(prior\s+|previous\s+|recent\s+|logged\s+)?(history|data|record)|\bnever\s+(been\s+)?(logged|done|performed)|\bfirst time\b|\bnot\s+(yet\s+)?(been\s+)?(logged|performed)\b|from (your )?body ?weight|based on (your )?body ?weight|\breps?\s*=\s*\d+\s+(to represent|as)\s+seconds\b/i;

export function stripNoHistoryClaims(text: string, historyExists: boolean): string {
  if (!historyExists) return text;
  return text
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => !NO_HISTORY_CLAIM.test(sentence))
    .join(" ")
    .trim();
}

/** How a suggested exercise reads in the list: "3 x 35 s", "3 × 10 reps", or "3 × 8 @ 50lb". */
export function describeSuggested(ex: SuggestedExercise): string {
  if (ex.timed) return `${ex.sets} x ${ex.durationSec ?? 0} s`;
  if (ex.bodyweight) return `${ex.sets} × ${ex.reps} reps`;
  return ex.weight > 0 ? `${ex.sets} × ${ex.reps} @ ${ex.weight}lb` : `${ex.sets} × ${ex.reps}, your weight`;
}

/** The entry a suggested exercise is logged as: a timed one in seconds, never as reps. */
export function suggestedToEntryFields(ex: SuggestedExercise): { sets: SetEntry[]; timed?: boolean; bodyweight?: boolean } {
  if (ex.setList && ex.setList.length > 0) {
    return { ...(ex.timed ? { timed: true } : {}), ...(ex.bodyweight ? { bodyweight: true } : {}), sets: copySets(ex.setList) };
  }
  const n = Math.max(1, ex.sets);
  if (ex.timed) {
    return { timed: true, sets: Array.from({ length: n }, () => ({ reps: 0, weight: 0, durationSec: ex.durationSec ?? 0 })) };
  }
  return {
    ...(ex.bodyweight ? { bodyweight: true } : {}),
    sets: Array.from({ length: n }, () => ({ reps: ex.reps, weight: ex.bodyweight ? 0 : ex.weight })),
  };
}

/** How a set list reads in the "Try:" line: "12×121, 12×143 lb", "3 × 35 s", or "10, 10, 9 reps". */
export function describeSetList(sets: SetEntry[], flags: { timed?: boolean; bodyweight?: boolean }): string {
  if (sets.length === 0) return "";
  if (flags.timed) {
    const seconds = sets.map((s) => s.durationSec ?? 0);
    return seconds.every((v) => v === seconds[0]) ? `${sets.length} × ${seconds[0]} s` : seconds.map((v) => `${v} s`).join(", ");
  }
  if (flags.bodyweight) return `${sets.map((s) => s.reps).join(", ")} reps`;
  return `${sets.map((s) => `${s.reps}×${s.weight}`).join(", ")} lb`;
}
