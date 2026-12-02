// Autocomplete for the exercise name: the library's names first, then (only when those don't fill the list) names the
// library also recognises, so typing "Chest Fly" or a brand name still finds the exercise instead of showing nothing.
import { EXERCISE_ALIASES, exerciseDisplayName } from "./exerciseMuscleMap";
import { fuzzyMatchNames } from "./fuzzyMatch";

const ALIAS_NAMES = Object.keys(EXERCISE_ALIASES).map(exerciseDisplayName);

export function suggestExerciseNames(typed: string, names: string[], historyNames: Set<string>, limit = 6): string[] {
  const primary = fuzzyMatchNames(typed, names, limit, historyNames);
  if (primary.length >= 3) return primary;
  const have = new Set(primary.map((n) => n.toLowerCase()));
  const extra = fuzzyMatchNames(typed, ALIAS_NAMES, limit)
    .filter((n) => !have.has(n.toLowerCase()))
    .slice(0, limit - primary.length);
  return [...primary, ...extra];
}
