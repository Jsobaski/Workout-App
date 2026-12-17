"use client";

import { useEffect, useState } from "react";
import DayNav from "@/components/DayNav";
import NutritionSection from "@/components/NutritionSection";
import WorkoutSection from "@/components/WorkoutSection";
import GolfActivitySection from "@/components/GolfActivitySection";
import AddFoodModal from "@/components/AddFoodModal";
import LogWorkoutModal from "@/components/LogWorkoutModal";
import { getSavedPin } from "@/lib/appPin";
import { useExerciseSettings } from "@/hooks/useExerciseSettings";
import SuggestWorkoutModal from "@/components/SuggestWorkoutModal";
import { suggestedToEntryFields } from "@/lib/daySuggestion";
import WorkoutSplitModal from "@/components/WorkoutSplitModal";
import LogGolfActivityModal from "@/components/LogGolfActivityModal";
import { useDayData } from "@/hooks/useDayData";
import { useCoachingContext } from "@/hooks/useCoachingContext";
import { useExerciseNames } from "@/hooks/useExerciseNames";
import { useRecentFoods } from "@/hooks/useRecentFoods";
import { useFoodHistory } from "@/hooks/useFoodHistory";
import { todayKey } from "@/lib/date";
import ProgressCards, { HolidayBanner } from "@/components/ProgressCards";
import { listAllWorkoutEntries } from "@/lib/db";
import { newWinsFromSave } from "@/lib/wins";
import { celebrate } from "@/lib/celebrate";
import { WorkoutEntry } from "@/lib/types";
import { SuggestedExercise, WorkoutSuggestion } from "@/lib/types";
import { inferMuscleGroups } from "@/lib/muscleGroups";

export default function DayViewPage() {
  const [dateKey, setDateKey] = useState(todayKey());
  const {
    foodEntries,
    workoutEntries,
    golfActivityEntries,
    addFoodEntry,
    updateFoodEntry,
    removeFoodEntry,
    addWorkoutEntry,
    updateWorkoutEntry,
    removeWorkoutEntry,
    addGolfActivityEntry,
    removeGolfActivityEntry,
  } = useDayData(dateKey);
  const { context: coachingContext } = useCoachingContext();
  const { settings: exerciseSettings } = useExerciseSettings();
  const exerciseNames = useExerciseNames(workoutEntries.length);
  const recentFoods = useRecentFoods(foodEntries.length);
  const foodHistory = useFoodHistory(foodEntries.length);

  // Saves a workout, then celebrates any new personal record, muscle tier-up or badge.
  // Celebration problems must never get in the way of saving.
  async function saveWorkout(entry: Omit<WorkoutEntry, "id" | "dateKey">) {
    let before: WorkoutEntry[] | null = null;
    try {
      before = await listAllWorkoutEntries();
    } catch {
      before = null;
    }
    await addWorkoutEntry(entry);
    if (!before) return;
    try {
      const after = await listAllWorkoutEntries();
      const wins = newWinsFromSave(before, after, dateKey, { bodyweightLb: coachingContext.currentWeightLb, settings: exerciseSettings });
      celebrate({ wins, logged: !before.some((e) => e.dateKey === dateKey) });
    } catch {
      // ignore
    }
  }

  const [showAddFood, setShowAddFood] = useState(false);
  const [showLogWorkout, setShowLogWorkout] = useState(false);
  const [showSuggest, setShowSuggest] = useState(false);
  const [aiUnlocked, setAiUnlocked] = useState(false);

  useEffect(() => {
    (async () => {
      setAiUnlocked(getSavedPin() !== null);
    })();
  }, []);
  const [showChooseSplit, setShowChooseSplit] = useState(false);
  const [showLogGolfActivity, setShowLogGolfActivity] = useState(false);
  const [workoutSuggestion, setWorkoutSuggestion] = useState<WorkoutSuggestion | null>(null);
  const [addedSuggestionNames, setAddedSuggestionNames] = useState<Set<string>>(new Set());

  function handleSuggestionLoaded(suggestion: WorkoutSuggestion) {
    setWorkoutSuggestion(suggestion);
    setAddedSuggestionNames(new Set());
  }

  async function handleAddSuggested(exercise: SuggestedExercise) {
    await saveWorkout({
      timestamp: Date.now(),
      exerciseName: exercise.name,
      muscleGroups:
        exercise.muscleGroups && exercise.muscleGroups.length > 0
          ? exercise.muscleGroups
          : inferMuscleGroups(exercise.name),
      // A timed exercise is logged in seconds, never as reps.
      ...suggestedToEntryFields(exercise),
    });
    setAddedSuggestionNames((prev) => new Set(prev).add(exercise.name));
  }

  return (
    <div className="space-y-4">
      <HolidayBanner />

      <DayNav dateKey={dateKey} onChange={setDateKey} />

      <WorkoutSection
        dateKey={dateKey}
        entries={workoutEntries}
        onAdd={() => setShowLogWorkout(true)}
        onSuggest={() => setShowSuggest(true)}
        canSuggest={aiUnlocked}
        bodyweightLb={coachingContext.currentWeightLb}
        exerciseSettings={exerciseSettings}
        onChooseSplit={() => setShowChooseSplit(true)}
        onUpdate={updateWorkoutEntry}
        onDelete={removeWorkoutEntry}
      />

      <GolfActivitySection
        entries={golfActivityEntries}
        onAdd={() => setShowLogGolfActivity(true)}
        onDelete={removeGolfActivityEntry}
      />

      <NutritionSection
        dateKey={dateKey}
        entries={foodEntries}
        targetCalories={[
          coachingContext.calorieTargetLow,
          coachingContext.calorieTargetHigh,
        ]}
        targetProtein={coachingContext.proteinTargetG}
        onAdd={() => setShowAddFood(true)}
        onUpdate={updateFoodEntry}
        onDelete={removeFoodEntry}
      />

      <ProgressCards refreshKey={workoutEntries.length} />

      {showAddFood && (
        <AddFoodModal
          recentFoods={recentFoods}
          foodHistory={foodHistory}
          onClose={() => setShowAddFood(false)}
          onSave={addFoodEntry}
        />
      )}

      {showLogWorkout && (
        <LogWorkoutModal
          exerciseNames={exerciseNames}
          onClose={() => setShowLogWorkout(false)}
          onSave={saveWorkout}
        />
      )}

      {showChooseSplit && (
        <WorkoutSplitModal
          onClose={() => setShowChooseSplit(false)}
          onSave={saveWorkout}
        />
      )}

      {showLogGolfActivity && (
        <LogGolfActivityModal
          onClose={() => setShowLogGolfActivity(false)}
          onSave={addGolfActivityEntry}
        />
      )}

      {showSuggest && (
        <SuggestWorkoutModal
          coachingContext={coachingContext}
          cached={workoutSuggestion}
          addedNames={addedSuggestionNames}
          onClose={() => setShowSuggest(false)}
          onLoaded={handleSuggestionLoaded}
          onAdd={handleAddSuggested}
          onLocked={() => setAiUnlocked(false)}
        />
      )}
    </div>
  );
}
