"use client";

import { useEffect, useMemo, useState } from "react";
import Modal from "./Modal";
import { SetEntry, SuggestedExercise, WorkoutEntry } from "@/lib/types";
import { describeSetList, planExercise } from "@/lib/daySuggestion";
import { todayKey } from "@/lib/date";
import { inferMuscleGroups } from "@/lib/muscleGroups";
import {
  SplitGroupId,
  WORKOUT_SPLIT_GROUPS,
  nextSplitDay,
  splitGroup,
} from "@/lib/workoutSplits";
import {
  findLastWorkoutEntryForExercise,
  getExerciseSettings,
  getSplitGroup,
  listAllWorkoutEntries,
  saveSplitGroup,
} from "@/lib/db";
import { ResolvedExerciseConfig, resolveExerciseConfig } from "@/lib/exerciseSettings";
import { formatShortDate } from "@/lib/date";

interface RowState {
  selected: boolean;
  sets: SetEntry[];
  bodyweight: boolean;
  /** Carried from the last session, so a timed exercise (a plank) is logged in seconds again. */
  timed: boolean;
  /** Data-generated note, e.g. when a layoff lowered the weight. */
  note?: string;
  /** The suggested ("Try") sets and why, the same plan as Suggest Today's Workout; absent when there is no history to build on. */
  trySets?: SetEntry[];
  tryWhy?: string;
}

// Restricted exercises are shown (so nothing silently disappears from the
// split) but are never pre-selected for logging. Their sets still come from the
// same plan as every other exercise, so checking one pre-fills it.
function defaultRow(plan: SuggestedExercise & { setList: SetEntry[] }, restricted: boolean): RowState {
  return {
    selected: !restricted,
    sets: plan.setList.map((s) => ({ ...s })),
    bodyweight: plan.bodyweight ?? false,
    timed: plan.timed ?? false,
    note: plan.note,
    ...(plan.progression && !restricted ? { trySets: plan.setList.map((s) => ({ ...s })), tryWhy: plan.progression } : {}),
  };
}

export default function WorkoutSplitModal({
  onClose,
  onSave,
}: {
  onClose: () => void;
  onSave: (entry: Omit<WorkoutEntry, "id" | "dateKey">) => Promise<void>;
}) {
  const [groupId, setGroupId] = useState<SplitGroupId | null>(null); // null until the remembered choice is read
  const [dayId, setDayId] = useState("");
  const [history, setHistory] = useState<WorkoutEntry[]>([]);
  const [lastEntries, setLastEntries] = useState<Record<string, WorkoutEntry | null>>({});
  const [configs, setConfigs] = useState<Record<string, ResolvedExerciseConfig | null>>({});
  const [rows, setRows] = useState<Record<string, RowState>>({});
  const [loadingDay, setLoadingDay] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const group = useMemo(() => splitGroup(groupId), [groupId]);
  const day = useMemo(() => group.days.find((d) => d.id === dayId) ?? group.days[0], [group, dayId]);

  // Open on the remembered group (Strength until one is chosen), at the next day of its rotation.
  useEffect(() => {
    (async () => {
      const [saved, entries] = await Promise.all([getSplitGroup(), listAllWorkoutEntries()]);
      setHistory(entries);
      setGroupId(saved);
      setDayId(nextSplitDay(splitGroup(saved), entries).id);
    })();
    // Only on mount — the user can still switch group or day afterward.
  }, []);

  function chooseGroup(id: SplitGroupId) {
    setGroupId(id);
    setDayId(nextSplitDay(splitGroup(id), history).id);
    void saveSplitGroup(id);
  }

  useEffect(() => {
    if (groupId === null) return;
    let cancelled = false;
    (async () => {
      setLoadingDay(true);
      const [entries, settings, allEntries] = await Promise.all([
        Promise.all(day.exercises.map((ex) => findLastWorkoutEntryForExercise(ex.name))),
        getExerciseSettings(),
        listAllWorkoutEntries(),
      ]);
      if (cancelled) return;
      const lastByName: Record<string, WorkoutEntry | null> = {};
      const configByName: Record<string, ResolvedExerciseConfig | null> = {};
      const initialRows: Record<string, RowState> = {};
      day.exercises.forEach((ex, i) => {
        lastByName[ex.name] = entries[i];
        configByName[ex.name] = resolveExerciseConfig(ex.name, settings);
        initialRows[ex.name] = defaultRow(
          planExercise({ split: ex, entries: allEntries, settings, today: todayKey() }),
          configByName[ex.name]?.restricted ?? false
        );
      });
      setConfigs(configByName);
      setLastEntries(lastByName);
      setRows(initialRows);
      setLoadingDay(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [day, groupId]);

  function updateRow(name: string, patch: Partial<RowState>) {
    setRows((prev) => ({ ...prev, [name]: { ...prev[name], ...patch } }));
  }

  function updateSet(name: string, index: number, field: keyof SetEntry, value: number) {
    setRows((prev) => ({
      ...prev,
      [name]: {
        ...prev[name],
        sets: prev[name].sets.map((s, i) => (i === index ? { ...s, [field]: value } : s)),
      },
    }));
  }

  function addSet(name: string) {
    setRows((prev) => {
      const current = prev[name].sets;
      const next = current.length > 0 ? { ...current[current.length - 1] } : { reps: 8, weight: 0 };
      return { ...prev, [name]: { ...prev[name], sets: [...current, next] } };
    });
  }

  function removeSet(name: string, index: number) {
    setRows((prev) => ({
      ...prev,
      [name]: { ...prev[name], sets: prev[name].sets.filter((_, i) => i !== index) },
    }));
  }

  function toggleBodyweight(name: string, checked: boolean) {
    setRows((prev) => ({
      ...prev,
      [name]: {
        ...prev[name],
        bodyweight: checked,
        sets: checked ? prev[name].sets.map((s) => ({ ...s, weight: 0 })) : prev[name].sets,
      },
    }));
  }

  const selectedCount = Object.values(rows).filter((r) => r.selected).length;

  async function handleLogSelected() {
    setSaving(true);
    setError(null);
    try {
      for (const exercise of day.exercises) {
        const row = rows[exercise.name];
        if (!row?.selected) continue;
        await onSave({
          timestamp: Date.now(),
          exerciseName: exercise.name,
          muscleGroups: inferMuscleGroups(exercise.name),
          sets: row.sets,
          bodyweight: row.bodyweight || undefined,
          timed: row.timed || undefined,
        });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save — try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title="Choose Today's Workout" onClose={onClose}>
      <div className="space-y-4">
        <div role="tablist" aria-label="Split" className="grid grid-cols-2 gap-1 rounded-full bg-neutral-900 p-1">
          {WORKOUT_SPLIT_GROUPS.map((g) => (
            <button
              key={g.id}
              type="button"
              role="tab"
              aria-selected={g.id === group.id}
              onClick={() => chooseGroup(g.id)}
              className={`rounded-full px-3 py-1.5 text-sm font-medium ${
                g.id === group.id ? "bg-neutral-700 text-neutral-50" : "text-neutral-400 hover:text-neutral-200"
              }`}
            >
              {g.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {group.days.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => setDayId(d.id)}
              className={`rounded-full px-3 py-1.5 text-xs font-medium ${
                d.id === dayId
                  ? "bg-emerald-400 text-neutral-950"
                  : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
              }`}
            >
              {d.label}
            </button>
          ))}
        </div>

        {loadingDay || groupId === null ? (
          <p className="py-4 text-center text-sm text-neutral-500">Loading history…</p>
        ) : (
          <div className="space-y-3">
            {day.exercises.map((exercise) => {
              const row = rows[exercise.name];
              const lastEntry = lastEntries[exercise.name];
              if (!row) return null;
              return (
                <div
                  key={exercise.name}
                  className={`rounded-lg border px-3 py-2.5 ${
                    row.selected
                      ? "border-emerald-800 bg-neutral-800/50"
                      : "border-neutral-800 bg-neutral-900/50"
                  }`}
                >
                  <label className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      checked={row.selected}
                      onChange={(e) => updateRow(exercise.name, { selected: e.target.checked })}
                      className="mt-0.5 h-4 w-4 shrink-0 rounded border-white/10 bg-neutral-900 accent-emerald-600"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-neutral-100">
                        {exercise.name}
                        {configs[exercise.name]?.restricted && (
                          <span className="ml-2 rounded-full bg-sky-950 px-2 py-0.5 text-[10px] font-medium text-sky-300">
                            {configs[exercise.name]?.restrictionNote ?? "restricted"}
                          </span>
                        )}
                        {!configs[exercise.name]?.restricted && configs[exercise.name]?.needsConfirmation && (
                          <span className="ml-2 rounded-full bg-amber-950 px-2 py-0.5 text-[10px] font-medium text-amber-300">
                            confirm first
                          </span>
                        )}
                      </div>
                      {row.note && <div className="text-xs text-amber-400">{row.note}</div>}
                      <div className="text-xs text-neutral-500">
                        {lastEntry ? (
                          <>
                            Last time ({formatShortDate(lastEntry.dateKey)}):{" "}
                            {lastEntry.sets
                              .map((s) =>
                                lastEntry.timed
                                  ? `${s.durationSec ?? 0}s`
                                  : lastEntry.bodyweight
                                    ? `${s.reps} reps`
                                    : `${s.reps}×${s.weight}lb`
                              )
                              .join(", ")}
                          </>
                        ) : (
                          <>Never logged</>
                        )}
                      </div>
                    </div>
                  </label>

                  {row.trySets && (
                    <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-emerald-900 bg-emerald-950/30 px-2.5 py-1.5 pl-6">
                      <div className="min-w-0 text-xs">
                        <div className="font-medium text-emerald-300">
                          Try: {describeSetList(row.trySets, { timed: row.timed, bodyweight: row.bodyweight })}
                        </div>
                        {row.tryWhy && <div className="text-neutral-400">{row.tryWhy}</div>}
                      </div>
                      {lastEntry && (
                        <button
                          type="button"
                          onClick={() => {
                            const onTry = JSON.stringify(row.sets) === JSON.stringify(row.trySets);
                            updateRow(exercise.name, {
                              sets: (onTry ? lastEntry.sets : row.trySets!).map((s) => ({ ...s })),
                              bodyweight: lastEntry.bodyweight ?? row.bodyweight,
                            });
                          }}
                          className="shrink-0 text-xs text-emerald-400 hover:underline"
                        >
                          {JSON.stringify(row.sets) === JSON.stringify(row.trySets) ? "Use last time" : "Use this"}
                        </button>
                      )}
                    </div>
                  )}

                  {row.selected && (
                    <div className="mt-2.5 space-y-1.5 pl-6">
                      <label className="flex items-center gap-2 text-xs text-neutral-400">
                        <input
                          type="checkbox"
                          checked={row.bodyweight}
                          onChange={(e) => toggleBodyweight(exercise.name, e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-white/10 bg-neutral-900 accent-emerald-600"
                        />
                        Bodyweight
                      </label>
                      {row.sets.map((s, i) => (
                        <div key={i} className="flex items-center gap-2">
                          <span className="w-10 text-xs text-neutral-500">Set {i + 1}</span>
                          {row.timed ? (
                            <input
                              type="number"
                              value={s.durationSec ?? 0}
                              onChange={(e) => updateSet(exercise.name, i, "durationSec", Number(e.target.value))}
                              placeholder="Seconds"
                              className="w-full rounded-xl border border-white/10 bg-neutral-900 px-2 py-1 text-sm text-neutral-100"
                            />
                          ) : (
                            <>
                              <input
                                type="number"
                                value={s.reps}
                                onChange={(e) => updateSet(exercise.name, i, "reps", Number(e.target.value))}
                                placeholder="Reps"
                                className="w-full rounded-xl border border-white/10 bg-neutral-900 px-2 py-1 text-sm text-neutral-100"
                              />
                              {!row.bodyweight && (
                                <input
                                  type="number"
                                  value={s.weight}
                                  onChange={(e) => updateSet(exercise.name, i, "weight", Number(e.target.value))}
                                  placeholder="Weight (lb)"
                                  className="w-full rounded-xl border border-white/10 bg-neutral-900 px-2 py-1 text-sm text-neutral-100"
                                />
                              )}
                            </>
                          )}
                          {row.sets.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeSet(exercise.name, i)}
                              className="text-neutral-500 hover:text-red-400"
                              aria-label="Remove set"
                            >
                              ✕
                            </button>
                          )}
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={() => addSet(exercise.name)}
                        className="text-xs text-emerald-400 hover:underline"
                      >
                        + Add set
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {error && <p className="text-xs text-red-400">{error}</p>}
      </div>

      <div className="mt-5 flex justify-end gap-2">
        <button
          onClick={onClose}
          className="rounded-full px-4 py-2 text-sm text-neutral-400 hover:bg-neutral-800"
        >
          Cancel
        </button>
        <button
          onClick={handleLogSelected}
          disabled={saving || loadingDay || selectedCount === 0}
          className="rounded-full bg-emerald-400 px-4 py-2 text-sm font-medium text-neutral-950 hover:bg-emerald-300 disabled:opacity-50"
        >
          {saving
            ? "Logging…"
            : `Log ${selectedCount} Exercise${selectedCount === 1 ? "" : "s"}`}
        </button>
      </div>
    </Modal>
  );
}
