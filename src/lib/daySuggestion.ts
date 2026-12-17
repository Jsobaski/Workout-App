// "Suggest Today's Workout": the exercises and numbers come from the user's own logs, not from the model. For each exercise of
// the split day (every one that isn't restricted) the starting point is its most recent session within the lookback, found
// through the library aliases, and the weights and reps follow the same progression rules as the rest of the app.
import { SetEntry, SuggestedExercise, WorkoutEntry } from "./types";
import { ExerciseSettingsData, resolveExerciseConfig } from "./exerciseSettings";
import { buildExerciseHistory, summarizeSets } from "./exerciseHistory";
import { fallbackStep, inferIncrement, loggedWeightsForGroup, nextLoggedWeight, suggestNextSets } from "./setSuggestions";
import { inferMuscleGroups } from "./muscleGroups";
import { shiftDateKey, formatShortDate } from "./date";
import { WorkoutSplitDay } from "./workoutSplits";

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

export function planSplitDay(input: {
  day: WorkoutSplitDay;
  entries: WorkoutEntry[];
  settings?: ExerciseSettingsData;
  today: string;
}): DayPlan {
  const { day, entries, settings, today } = input;
  const cutoff = shiftDateKey(today, -HISTORY_LOOKBACK_DAYS);
  const inWindow = entries.filter((e) => e.dateKey >= cutoff && e.dateKey <= today);
  const exercises: SuggestedExercise[] = [];
  const skippedRestricted: string[] = [];

  for (const split of day.exercises) {
    const cfg = resolveExerciseConfig(split.name, settings);
    if (cfg?.restricted) {
      skippedRestricted.push(split.name);
      continue;
    }
    const base: Pick<SuggestedExercise, "name" | "muscleGroups"> = { name: split.name, muscleGroups: inferMuscleGroups(split.name) };
    const history = buildExerciseHistory(inWindow, split.name);

    if (!history) {
      // Nothing in the lookback. Say exactly that (and whether it was ever logged), and leave the weight to the user.
      const older = buildExerciseHistory(entries.filter((e) => e.dateKey <= today), split.name);
      const lastOld = older?.sessions[older.sessions.length - 1];
      const timedBlank = !older && LOOKS_TIMED.test(split.name);
      exercises.push({
        ...base,
        ...BLANK_START,
        weight: 0,
        ...(timedBlank ? { reps: 0, timed: true, durationSec: BLANK_HOLD_SECONDS } : {}),
        bodyweight: timedBlank ? undefined : split.bodyweight || undefined,
        reasoning: lastOld
          ? `Last logged ${formatShortDate(lastOld.dateKey)}, more than ${HISTORY_LOOKBACK_DAYS} days ago: pick a starting weight.`
          : "Not logged yet: pick a starting weight and log it so it can be built on.",
      });
      continue;
    }

    const last = history.sessions[history.sessions.length - 1];
    const lastLabel = `Last time (${formatShortDate(last.dateKey)}): ${summarizeSets(last.sets, last.flags)}.`;

    // Timed: seconds per set, starting from the longest set of the last session. Never reps.
    if (history.metric === "seconds") {
      exercises.push({
        ...base,
        sets: last.sets.length,
        reps: 0,
        weight: 0,
        timed: true,
        durationSec: Math.max(...last.sets.map((s) => s.durationSec ?? 0)),
        reasoning: `${lastLabel} Same hold again.`,
      });
      continue;
    }

    const loggedWeights = loggedWeightsForGroup(entries, split.name, settings);
    const suggestion = suggestNextSets(history, today, { settings, loggedWeights });
    // A long layoff doesn't lower the weight: the same session is repeated (the progression rule is add or repeat).
    const sets: SetEntry[] = !suggestion || suggestion.kind === "ease-back" ? last.sets.map((s) => ({ ...s })) : suggestion.sets;
    const reason = !suggestion || suggestion.kind === "ease-back" ? "Repeat that session." : suggestion.reason;

    if (history.metric === "reps") {
      exercises.push({ ...base, sets: sets.length, reps: sets[0].reps, weight: 0, bodyweight: true, reasoning: `${lastLabel} ${reason}.` });
      continue;
    }

    let weight = Math.max(...sets.map((s) => s.weight));
    let reps = sets[0].reps;
    let why = reason;
    if (reps > MAX_STRENGTH_REPS) {
      // Reps stay at or under the cap: if the last session already reached it, the weight goes up instead.
      const lastTop = Math.max(...last.sets.map((s) => s.weight));
      if (Math.min(...last.sets.filter((s) => s.weight >= lastTop * 0.9).map((s) => s.reps)) >= MAX_STRENGTH_REPS && weight <= lastTop) {
        const next = nextLoggedWeight(history.sessions.flatMap((x) => x.sets.map((s) => s.weight)), lastTop);
        weight = next ?? round2(lastTop + (inferIncrement(loggedWeights) ?? fallbackStep(lastTop)));
        why = `Every working set reached ${MAX_STRENGTH_REPS} reps: add ${fmt(weight - lastTop)} lb and start back at 8`;
        reps = 8;
      } else {
        reps = MAX_STRENGTH_REPS;
      }
    }
    exercises.push({ ...base, sets: sets.length, reps, weight, reasoning: `${lastLabel} ${why}.` });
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
  const n = Math.max(1, ex.sets);
  if (ex.timed) {
    return { timed: true, sets: Array.from({ length: n }, () => ({ reps: 0, weight: 0, durationSec: ex.durationSec ?? 0 })) };
  }
  return {
    ...(ex.bodyweight ? { bodyweight: true } : {}),
    sets: Array.from({ length: n }, () => ({ reps: ex.reps, weight: ex.bodyweight ? 0 : ex.weight })),
  };
}
