// The built-in training splits behind "Choose Today's Workout": two groups of four days, picked with a toggle.
// Exercise names are library names (see exerciseMuscleMap.ts), so "last time" lookups and scoring resolve them through the
// same aliases as everything else. Weights and reps are never stored here: they come from each exercise's last logged session.
import { canonicalExerciseKey } from "./exerciseMuscleMap";

export interface SplitExercise {
  name: string;
  /** Logged as bodyweight by default (the load credit still comes from the exercise's library settings). */
  bodyweight?: boolean;
}

export interface WorkoutSplitDay {
  id: string;
  label: string;
  exercises: SplitExercise[];
}

export type SplitGroupId = "golf" | "strength";

export interface WorkoutSplitGroup {
  id: SplitGroupId;
  label: string;
  /** In rotation order: after the last day the rotation starts again at the first. */
  days: WorkoutSplitDay[];
}

/** For anyone who has never chosen. */
export const DEFAULT_SPLIT_GROUP: SplitGroupId = "strength";

const ex = (name: string, bodyweight?: boolean): SplitExercise => (bodyweight ? { name, bodyweight } : { name });

export const WORKOUT_SPLIT_GROUPS: WorkoutSplitGroup[] = [
  {
    id: "golf",
    label: "Golf Speed",
    days: [
      {
        id: "golf1",
        label: "Speed 1 — Pull + Rotation",
        exercises: [
          ex("Lat Pulldown"),
          ex("Cable Row"),
          ex("Rear Delt Machine"),
          ex("Cable Face Pulls"),
          ex("Half-Kneeling Pallof Press"),
          ex("Standing Cable Woodchopper (Low-to-High)"),
          ex("Single Arm Biceps Curl Machine"),
          ex("Reverse Curl"),
          ex("Wrist Curl"),
          ex("Side Plank"),
          ex("Captain's Chair Knee Raises", true),
        ],
      },
      {
        id: "golf2",
        label: "Speed 2 — Lower A (Hinge/Squat)",
        exercises: [ex("Trap Bar Deadlift"), ex("Goblet Squat"), ex("Lying Leg Curl"), ex("Back Extension"), ex("Side Plank")],
      },
      {
        id: "golf3",
        label: "Speed 3 — Push",
        exercises: [
          ex("Incline Chest Press Machine"),
          ex("Chest Press Machine"),
          ex("Lateral Raise Machine"),
          ex("Tricep Extension Machine"),
          ex("Wrist Curl"),
          ex("Captain's Chair Knee Raises", true),
        ],
      },
      {
        id: "golf4",
        label: "Speed 4 — Lower B (Power/Rotation)",
        exercises: [
          ex("Leg Press"),
          ex("Glute Press Machine"),
          ex("Hip Abduction Machine"),
          ex("Hip Adduction Machine"),
          ex("Standing Cable Woodchopper (Low-to-High)"),
          ex("Landmine Rotational Press"),
        ],
      },
    ],
  },
  {
    id: "strength",
    label: "Strength",
    days: [
      {
        id: "strength1",
        label: "Strength 1 — Push",
        exercises: [
          ex("DB Bench Press"),
          ex("Incline DB Press"),
          ex("DB Shoulder Press"),
          ex("Lateral Raise Machine"),
          ex("Tricep Pushdown"),
          ex("DB Overhead Tricep Extension"),
        ],
      },
      {
        id: "strength2",
        label: "Strength 2 — Legs A (quad focus)",
        exercises: [ex("Back Squat"), ex("Leg Press"), ex("Leg Extension"), ex("Standing Calf Raise"), ex("Captain's Chair Knee Raises", true)],
      },
      {
        id: "strength3",
        label: "Strength 3 — Pull",
        exercises: [ex("Lat Pulldown"), ex("Cable Row"), ex("Rear Delt Machine"), ex("Cable Face Pulls"), ex("DB Bicep Curl"), ex("Hammer Curl"), ex("Reverse Curl")],
      },
      {
        id: "strength4",
        label: "Strength 4 — Legs B (hinge focus)",
        exercises: [
          ex("Trap Bar Deadlift"),
          ex("DB Romanian Deadlift"),
          ex("Lying Leg Curl"),
          ex("DB Bulgarian Split Squat"),
          ex("Back Extension"),
          ex("Standing Calf Raise"),
        ],
      },
    ],
  },
];

export function splitGroup(id: string | null | undefined): WorkoutSplitGroup {
  return WORKOUT_SPLIT_GROUPS.find((g) => g.id === id) ?? WORKOUT_SPLIT_GROUPS.find((g) => g.id === DEFAULT_SPLIT_GROUP)!;
}

export function isSplitGroupId(value: unknown): value is SplitGroupId {
  return WORKOUT_SPLIT_GROUPS.some((g) => g.id === value);
}

const keyOf = (name: string) => canonicalExerciseKey(name) ?? name.trim().toLowerCase();

interface LoggedExercise {
  exerciseName: string;
  dateKey: string;
}

/**
 * The day of the group that was most recently completed, from the logs: take the latest date on which anything from the group's
 * days was logged, and of the days that exercise belongs to pick the one with the most of its exercises logged that date (names
 * match through the library aliases, so a branded or variant name still counts). Null when nothing from the group was ever logged.
 */
export function lastCompletedDayIndex(group: WorkoutSplitGroup, entries: LoggedExercise[]): number | null {
  const dayKeys = group.days.map((d) => new Set(d.exercises.map((e) => keyOf(e.name))));
  const inGroup = entries.filter((e) => dayKeys.some((keys) => keys.has(keyOf(e.exerciseName))));
  if (inGroup.length === 0) return null;
  const latestDate = inGroup.reduce((latest, e) => (e.dateKey > latest ? e.dateKey : latest), "");
  const loggedThatDay = new Set(inGroup.filter((e) => e.dateKey === latestDate).map((e) => keyOf(e.exerciseName)));
  let best = 0;
  let bestCount = -1;
  dayKeys.forEach((keys, i) => {
    const count = [...keys].filter((k) => loggedThatDay.has(k)).length;
    if (count > bestCount) {
      best = i;
      bestCount = count;
    }
  });
  return best;
}

/** The day to do next: the one after the most recently completed day of this group, or its first day with no history. */
export function nextSplitDay(group: WorkoutSplitGroup, entries: LoggedExercise[]): WorkoutSplitDay {
  const last = lastCompletedDayIndex(group, entries);
  return group.days[last === null ? 0 : (last + 1) % group.days.length];
}

/**
 * Keeps only the suggested exercises that belong to the day (matched through the library aliases). The suggestion is limited to
 * the active group's next day whatever the model returned.
 */
export function restrictToSplitDay<T extends { name: string }>(exercises: T[], day: WorkoutSplitDay): T[] {
  const allowed = new Set(day.exercises.map((e) => keyOf(e.name)));
  return exercises.filter((e) => allowed.has(keyOf(e.name)));
}
