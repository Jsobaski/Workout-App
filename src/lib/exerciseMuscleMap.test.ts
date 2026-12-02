import { describe, expect, it } from "vitest";
import { canonicalExerciseKey, lookupExerciseMapping } from "./exerciseMuscleMap";
import { exercisesForMuscle } from "./exerciseSuggestions";
import { inferMuscleGroups } from "./muscleGroups";

// Exact exercise names from a real user bug report: these showed up in the
// "needs mapping" banner despite representing real training — either the
// old generic split placeholder names (Core/Curls/Woodchopper/Cable Tricep
// Work, from before the split was renamed to specific exercises) or real
// gym equipment/variant names that were never in the mapping table.
const userLoggedNames = [
  "Cable Face pulls",
  "Cable Tricep Work",
  "Captain chair knee raises",
  "Chest Press - Nautilus Machine",
  "Core",
  "Curls",
  "DB Overhead Tricep extension",
  "Deltoid raise machine",
  "Face Pulls",
  "Hoist preacher curl machine",
  "Lying Leg Curl",
  "Nautilus Angled Leg Press Plate Loaded",
  "Landmine Rotational Press",
  "Nautilus Impact Tricep Extension",
  "Nautilus Leverage Chest press",
  "Nautilus Leverage Incline Chest press",
  "Nautilus impact bicep curl",
  "Nautilus impact rear deltoid machine",
  "Romanian Deadlift straight bar",
  "Shoulder Press machine",
  "Single Arm Cable Tricep Extension",
  "Standing Cable Woodchoppers (high to low)",
  "Standing Calf",
  "Straight Bar Tricep Pushdown",
  "Woodchopper",
];

describe("real-world unmapped names from user report", () => {
  for (const name of userLoggedNames) {
    it(`resolves "${name}"`, () => {
      expect(lookupExerciseMapping(name)).not.toBeNull();
    });
  }
});

describe("legacy split placeholder names", () => {
  it("scores but never gets suggested as a new exercise to do", () => {
    const suggestions = exercisesForMuscle("abs", 10);
    expect(suggestions).not.toContain("Core");
    expect(suggestions).not.toContain("Woodchopper");
  });

  it("the apostrophe-free and apostrophe'd Captain's Chair variants both resolve", () => {
    expect(lookupExerciseMapping("Captain's Chair Knee Raises")).not.toBeNull();
    expect(lookupExerciseMapping("Captain chair knee raises")).not.toBeNull();
  });
});

describe("glute medius / hip stability exercises", () => {
  const glutesMedExercises = [
    "Side-Lying Hip Abduction",
    "Banded Lateral Walks",
    "Clamshells with Band",
    "Single-Leg Romanian Deadlift",
    "Side Plank with Leg Raise",
    "Step-Ups",
    "Cable Hip Abduction",
    "Reverse Clamshells",
    "Leg Bridge",
    "Single Leg Bridge",
    "Single Leg Bridges",
  ];

  for (const name of glutesMedExercises) {
    it(`resolves "${name}" and contributes to glutes`, () => {
      const mapping = lookupExerciseMapping(name);
      expect(mapping).not.toBeNull();
      expect(mapping!.muscles.some((m) => m.group === "glutes")).toBe(true);
    });
  }

  it("suggests glute-med work for the glutes muscle group", () => {
    const suggestions = exercisesForMuscle("glutes", 10);
    expect(suggestions.length).toBeGreaterThan(0);
  });
});

describe("back extensions", () => {
  for (const name of ["Back Extension", "Back Extensions"]) {
    it(`resolves "${name}" to lower back`, () => {
      const mapping = lookupExerciseMapping(name);
      expect(mapping).not.toBeNull();
      expect(mapping!.muscles.find((m) => m.group === "lowerBack")?.weight).toBe(1.0);
    });
  }
});

describe("leg curl and angled leg press", () => {
  it("Lying Leg Curl trains hamstrings (primary), and the plate-loaded angled leg press is a Leg Press", () => {
    const curl = lookupExerciseMapping("Lying Leg Curl")!;
    expect(curl.muscles.find((m) => m.group === "hamstrings")!.weight).toBe(1);
    expect(canonicalExerciseKey("Nautilus Angled Leg Press Plate Loaded")).toBe("leg press");
    expect(lookupExerciseMapping("Nautilus Angled Leg Press Plate Loaded")!.muscles.find((m) => m.group === "quads")!.weight).toBe(1);
    expect(exercisesForMuscle("hamstrings", 20)).toContain("Lying Leg Curl");
  });
});

describe("exercises added from the user's checklist", () => {
  const primaryOf = (name: string) => lookupExerciseMapping(name)!.muscles.filter((m) => m.weight >= 1).map((m) => m.group).sort();
  const cases: [string, string[]][] = [
    ["Seated Leg Curl", ["hamstrings"]], ["Standing Leg Curl", ["hamstrings"]], ["Hack Squat", ["quads"]],
    ["Good Morning", ["hamstrings", "lowerBack"]], ["Forward Lunge", ["glutes", "quads"]], ["Hip Abduction Machine", ["glutes"]],
    ["Cable Glute Kickback", ["glutes"]], ["Glute Press Machine", ["glutes"]], ["Nautilus Glute Press", ["glutes"]], ["Frog Pump", ["glutes"]], ["Seated Calf Raise", ["calves"]], ["Sled Push", ["glutes", "quads"]],
    ["Nordic Curl", ["hamstrings"]], ["Incline Barbell Bench", ["frontDelts", "upperChest"]], ["Decline Bench", ["midLowerChest"]],
    ["Close-Grip Bench", ["triceps"]], ["Dumbbell Fly", ["midLowerChest"]], ["Cable Fly", ["midLowerChest"]],
    ["Pec Deck (Machine Fly)", ["midLowerChest"]], ["Shrugs", ["traps"]], ["DB Shrugs", ["traps"]], ["T-Bar Row", ["upperBack"]],
    ["One-Arm Dumbbell Row", ["upperBack"]], ["Chest-Supported Row", ["upperBack"]], ["Rear Delt Fly (Reverse Fly)", ["sideRearDelts"]],
    ["Arnold Press", ["frontDelts"]], ["EZ-Bar Curl", ["biceps"]], ["Barbell Curl", ["biceps"]], ["Cable Curl", ["biceps"]],
    ["Concentration Curl", ["biceps"]], ["Rope Overhead Tricep Extension", ["triceps"]], ["Tricep Kickback", ["triceps"]],
    ["Bench Dips", ["triceps"]], ["Close-Grip Push-Up", ["triceps"]], ["Crunch", ["abs"]], ["Cable Crunch", ["abs"]],
    ["Sit-Up", ["abs"]], ["Bicycle Crunch", ["abs"]], ["Ab Wheel Rollout", ["abs"]], ["Russian Twist", ["obliques"]],
    ["Side Plank", ["obliques"]], ["Bird Dog", ["lowerBack"]], ["Kettlebell Swing", ["glutes", "hamstrings"]],
    ["Battle Ropes", ["forearms", "frontDelts"]], ["Wide-Grip Pulldown", ["lats"]],
  ];
  for (const [name, primary] of cases) {
    it(`maps "${name}" to ${primary.join(" + ")}`, () => {
      expect(lookupExerciseMapping(name), name).not.toBeNull();
      expect(primaryOf(name)).toEqual(primary);
    });
  }

  it("Hip Adduction Machine and Pullover only give incidental credit (adductors aren't tracked; pulldown owns lats)", () => {
    expect(primaryOf("Hip Adduction Machine")).toEqual([]);
    expect(primaryOf("Pullover")).toEqual([]);
  });

  it("wrist curls map to forearms, palms up and palms down as separate lifts", () => {
    expect(canonicalExerciseKey("Wrist Curls (Palms Up)")).toBe("wrist curl");
    expect(canonicalExerciseKey("Wrist Curls (Palms Down)")).toBe("reverse wrist curl");
    for (const name of ["Wrist Curls (Palms Up)", "Wrist Curls (Palms Down)"]) {
      expect(primaryOf(name)).toEqual(["forearms"]);
    }
  });

  it("DB Shrugs is its own per-hand lift; the dumbbell spellings resolve to it, barbell shrugs stay separate", () => {
    for (const alias of ["DB Shrugs", "Dumbbell Shrugs", "DB Shrug", "dumbbell shrug"]) expect(canonicalExerciseKey(alias), alias).toBe("db shrugs");
    expect(canonicalExerciseKey("Shrugs")).toBe("shrugs");
    expect(canonicalExerciseKey("Barbell Shrugs")).toBe("shrugs");
  });

  it("farmer carry and hold variants: single-arm lifts are their own, holds are timed consistency work", () => {
    const cases: [string, string][] = [
      ["Single Arm Farmer Carry", "single arm farmer carry"], ["One Arm Farmer Carry", "single arm farmer carry"], ["Suitcase Carry", "single arm farmer carry"],
      ["Farmer Hold", "farmer hold"], ["Farmer's Hold", "farmer hold"],
      ["Single Arm Farmer Hold", "single arm farmer hold"], ["Suitcase Hold", "single arm farmer hold"],
      ["Farmer Carry", "farmer carry"], ["Farmers Carry", "farmer carry"],
    ];
    for (const [name, key] of cases) expect(canonicalExerciseKey(name), name).toBe(key);
    for (const name of ["Single Arm Farmer Carry", "Farmer Hold", "Single Arm Farmer Hold"]) expect(primaryOf(name), name).toEqual(["forearms", "traps"]);
    expect(lookupExerciseMapping("Single Arm Farmer Carry")!.muscles.find((m) => m.group === "obliques")!.weight).toBeLessThan(1);
    expect(lookupExerciseMapping("Farmer Hold")!.scoring.method).toBe("volumeOnly");
    expect(lookupExerciseMapping("Single Arm Farmer Hold")!.scoring.method).toBe("volumeOnly");
    expect(inferMuscleGroups("Single Arm Farmer Hold")).toEqual(expect.arrayContaining(["Back", "Core"]));
  });

  it("variants resolve to the same exercise", () => {
    for (const [alias, canon] of [["Wide-Grip Pulldown", "lat pulldown"], ["Pec Deck (Machine Fly)", "pec deck"], ["Reverse Fly", "rear delt fly"], ["lunges", "forward lunge"], ["EZ Curl", "ez-bar curl"], ["Sit-ups", "sit-up"]]) {
      expect(canonicalExerciseKey(alias), alias).toBe(canon);
    }
  });

  it("Glute Press (standing, one leg, stack) and Glute Drive (seated hip thrust, plates) are different machines", () => {
    for (const alias of ["Glute Press", "Nautilus Glute Press", "Standing Glute Press", "Glute Press Machine"]) {
      expect(canonicalExerciseKey(alias), alias).toBe("glute press machine");
    }
    for (const alias of ["Glute Drive Machine", "Glute Drive", "Hammer Strength Glute Drive", "Hip Thrust Machine", "Seated Hip Thrust Machine"]) {
      expect(canonicalExerciseKey(alias), alias).toBe("glute drive machine");
    }
    const drive = lookupExerciseMapping("Glute Drive Machine")!;
    expect(drive.muscles.filter((m) => m.weight >= 1).map((m) => m.group)).toEqual(["glutes"]);
    expect(drive.muscles.find((m) => m.group === "hamstrings")!.weight).toBeLessThan(1);
    expect(drive.patterns).toContain("hip_hinge");
    expect(drive.scoring).toEqual({ method: "standard", family: "hipThrust" });
    // The barbell hip thrust stays its own lift.
    expect(canonicalExerciseKey("Hip Thrust")).toBe("hip thrust");
  });

  it("Nautilus Chest Fly is the seated chest fly machine (Pec Deck): chest primary, stack load, scored", () => {
    for (const name of ["Nautilus Chest Fly", "Nautilus Chest Fly Machine", "Chest Fly Machine", "Pec Deck", "Pec Fly", "Pec Fly Machine", "Nautilus Pec Fly", "Nautilus Pec Fly Machine"]) {
      expect(canonicalExerciseKey(name), name).toBe("pec deck");
    }
    const m = lookupExerciseMapping("Nautilus Chest Fly")!;
    expect(m.muscles.filter((x) => x.weight >= 1).map((x) => x.group)).toEqual(["midLowerChest"]);
    expect(m.loadBasis).toBe("stack");
    expect(m.scoring.method).toBe("proxy");
  });

  it("movement-pattern tags are on the new hinge, rotation, split-stance and squat exercises", () => {
    const tags = (n: string) => lookupExerciseMapping(n)!.patterns ?? [];
    expect(tags("Good Morning")).toContain("hip_hinge");
    expect(tags("Kettlebell Swing")).toContain("hip_hinge");
    expect(tags("Russian Twist")).toContain("rotation");
    expect(tags("Forward Lunge")).toContain("split_stance");
    expect(tags("Hack Squat")).toContain("squat");
  });
});

import { buildExerciseHistory } from "./exerciseHistory";
import { buildMuscleSeedData } from "./muscleSeedData";
import { COMMON_EXERCISES } from "./commonExercises";
import { nameKey } from "./exerciseDuplicates";
import { computeMuscleEngine } from "./muscleEngine";
import { WorkoutEntry } from "./types";

describe("generic and duplicate names resolve automatically", () => {
  const log = (id: string, dateKey: string, exerciseName: string, weight: number): WorkoutEntry => ({
    id, dateKey, timestamp: Date.parse(`${dateKey}T12:00:00`), exerciseName, muscleGroups: [], sets: [{ reps: 10, weight }],
  });

  it('"Curls" resolves to DB Bicep Curl with no manual linking, and its history joins that lift', () => {
    expect(canonicalExerciseKey("Curls")).toBe("db bicep curl");
    expect(canonicalExerciseKey("curls")).toBe("db bicep curl");
    const entries = [log("a", "2026-10-01", "Curls", 25), log("b", "2026-10-08", "DB Bicep Curl", 30)];
    expect(buildExerciseHistory(entries, "Curls")!.sessions).toHaveLength(2);
    expect(buildExerciseHistory(entries, "DB Bicep Curl")!.sessions).toHaveLength(2);
    expect(computeMuscleEngine(entries, 205, "2026-10-10").needsMapping).toEqual([]);
  });

  it("every name in the sample data resolves to a library exercise, and no two library names differ only in spelling", () => {
    const seedNames = Array.from(new Set(buildMuscleSeedData("2026-10-17").map((e) => e.exerciseName)));
    for (const name of seedNames) expect(canonicalExerciseKey(name), name).not.toBeNull();
    const byKey = new Map<string, Set<string | null>>();
    for (const name of [...seedNames, ...COMMON_EXERCISES]) {
      const k = nameKey(name);
      byKey.set(k, (byKey.get(k) ?? new Set()).add(canonicalExerciseKey(name)));
    }
    for (const [k, keys] of byKey) expect(keys.size, `${k} resolves to several lifts: ${[...keys].join(", ")}`).toBe(1);
  });
});
