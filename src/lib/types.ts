import { BandColor } from "./bands";

export interface SetEntry {
  reps: number;
  weight: number;
  durationSec?: number; // set when the parent entry is timed (e.g. plank holds) — reps is unused then
  bandColor?: BandColor; // set when the parent entry is banded — stands in for weight
}

export interface WorkoutEntry {
  id: string;
  dateKey: string; // YYYY-MM-DD, local calendar day
  timestamp: number; // ms epoch, when logged
  exerciseName: string;
  muscleGroups: string[];
  sets: SetEntry[];
  bodyweight?: boolean; // no added weight — e.g. pull-ups, knee raises
  timed?: boolean; // logged by duration (seconds held) rather than reps — e.g. planks
  banded?: boolean; // resistance comes from a band color, not a numeric weight
  notes?: string;
  /** Movements logged together as a superset / circuit share this id (they alternate sets). */
  supersetId?: string;
}

export interface BodyMeasurementEntry {
  id: string;
  dateKey: string; // YYYY-MM-DD, local calendar day
  timestamp: number; // ms epoch, when logged
  weightLb?: number;
  bodyFatPct?: number;
  neckIn?: number;
  shouldersIn?: number;
  chestIn?: number;
  waistIn?: number;
  hipsIn?: number;
  bicepIn?: number;
  forearmIn?: number;
  thighIn?: number;
  calfIn?: number;
  notes?: string;
}

export type GolfActivityType =
  | "full_round"
  | "nine_holes"
  | "simulator"
  | "practice_range"
  | "short_game";

export interface GolfActivityEntry {
  id: string;
  dateKey: string; // YYYY-MM-DD, local calendar day
  timestamp: number; // ms epoch, when logged
  activityType: GolfActivityType;
  durationMin: number | null;
  notes?: string;
}

export type FoodSource = "typed" | "photo";

export interface FoodEntry {
  id: string;
  dateKey: string; // YYYY-MM-DD, local calendar day
  timestamp: number; // ms epoch
  itemName: string;
  calories: number;
  proteinG: number;
  source: FoodSource;
  photoThumbnail?: Blob;
  confidenceNote?: string;
}

export interface CoachingContext {
  key: "coachingContext";
  goals: string;
  ageRange: string;
  heightIn: number | null;
  currentWeightLb: number | null;
  activityLevel: string;
  trainingFrequencyTarget: number | null;
  calorieTargetLow: number | null;
  calorieTargetHigh: number | null;
  proteinTargetG: number | null;
  injuryNotes: string;
}

export interface FoodEstimate {
  item: string;
  calories: number;
  protein_g: number;
  confidence_note: string;
}

export interface SuggestedExercise {
  name: string;
  sets: number;
  reps: number;
  weight: number;
  reasoning: string;
  muscleGroups?: string[];
  caution?: string;
  /** A timed exercise (a plank): suggested and logged in seconds per set, never as reps. */
  timed?: boolean;
  durationSec?: number;
  /** Logged by reps with no added weight. */
  bodyweight?: boolean;
  /** The exact sets to log (the plan's source of truth); sets/reps/weight above summarise them. */
  setList?: SetEntry[];
  /** Short data-generated note, e.g. when a layoff lowered the weight. */
  note?: string;
  /** Why these numbers (the progression rule that applied), without the "Last time" part; absent when there is no history. */
  progression?: string;
}

export interface WorkoutSuggestion {
  exercises: SuggestedExercise[];
  summary: string;
  /** The split day this suggestion was limited to (so a cached one is refreshed when the next day changes). */
  splitDayId?: string;
}

// Neutral on purpose: nothing about goals, sport, injuries or nutrition is
// assumed. Everything here is the user's own input (Settings), stored locally.
export const DEFAULT_COACHING_CONTEXT: CoachingContext = {
  key: "coachingContext",
  goals: "",
  ageRange: "",
  heightIn: null,
  currentWeightLb: null,
  activityLevel: "",
  trainingFrequencyTarget: null,
  calorieTargetLow: null,
  calorieTargetHigh: null,
  proteinTargetG: null,
  injuryNotes: "",
};
