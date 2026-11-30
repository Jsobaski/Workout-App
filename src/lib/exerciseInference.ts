// Suggests a muscle mapping for an exercise name the library doesn't know, from keywords in the name. The suggestion is
// applied by default (no dialog, no linking), is always consistency-only (no strength table is ever invented for it),
// and anything it can't recognise stays under "Needs mapping". Pure, and neutral: it knows nothing about any one user.
import type { ExerciseMapping } from "./exerciseMuscleMap";
import { MINOR_MUSCLE_WEIGHT, SECONDARY_MUSCLE_WEIGHT } from "./muscleScoreConfig";
import type { MuscleGroupId } from "./muscleTaxonomy";

export interface InferredMapping {
  mapping: ExerciseMapping;
  /** Plain-language reason, shown where the auto-mapping is listed. */
  reason: string;
}

const primary = (...groups: MuscleGroupId[]) => groups.map((group) => ({ group, weight: 1.0 }));
const secondary = (...groups: MuscleGroupId[]) => groups.map((group) => ({ group, weight: SECONDARY_MUSCLE_WEIGHT }));
const minor = (...groups: MuscleGroupId[]) => groups.map((group) => ({ group, weight: MINOR_MUSCLE_WEIGHT }));

/** Consistency-only: reps/time and how often it is done, never a strength table; no bodyweight credit unless the user sets one. */
const consistencyOnly = (muscles: ExerciseMapping["muscles"]): ExerciseMapping => ({
  muscles,
  scoring: { method: "volumeOnly" },
  bodyweightFraction: 0,
});

interface Rule {
  /** Names that match this are skipped by the rule (e.g. shoulder "external rotation" is not core rotation). */
  unless?: RegExp;
  pattern: RegExp;
  reason: string;
  muscles: ExerciseMapping["muscles"];
}

// First match wins, so more specific rules come first.
const RULES: Rule[] = [
  // Muscles the model doesn't track: an explicit "no muscle credit" instead of guessing a wrong muscle.
  { pattern: /tibialis|\btibs?\b|\bshins?\b|ankle (dorsi|invert|evert)|\bneck\b/i, reason: "works a muscle this app doesn't track (no muscle credit)", muscles: [] },
  {
    pattern: /pallof|anti.?rotation|rotation|rotate|twist|wood.?chop|\bchop\b|torso/i,
    unless: /external|internal|rotator|shoulder|face.?pull|hip rotation|neck/i,
    reason: "rotation / twist / chop / Pallof work trains the obliques, with the abs helping",
    muscles: [...primary("obliques"), ...secondary("abs")],
  },
  { pattern: /abduct|clamshell|lateral walk|monster walk|outer thigh/i, reason: "hip abduction trains the glutes", muscles: primary("glutes") },
  { pattern: /adduct|inner thigh|copenhagen/i, reason: "hip adduction is mostly incidental glute work (adductors aren't tracked)", muscles: secondary("glutes") },
  {
    pattern: /\bplanks?\b|dead.?bug|crunch|sit.?up|ab wheel|rollout|hollow (hold|body)|leg raise|knee raise|v.?up|\babs?\b/i,
    reason: "core work trains the abs",
    muscles: [...primary("abs"), ...minor("obliques")],
  },
  { pattern: /\bcalf\b|\bcalves\b|heel raise|soleus/i, reason: "calf work trains the calves", muscles: primary("calves") },
];

export function inferMappingFromName(exerciseName: string): InferredMapping | null {
  const name = exerciseName.trim();
  if (!name) return null;
  for (const rule of RULES) {
    if (rule.pattern.test(name) && !(rule.unless && rule.unless.test(name))) {
      return { mapping: consistencyOnly(rule.muscles), reason: rule.reason };
    }
  }
  return null;
}
