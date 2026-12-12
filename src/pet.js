// Pet mode (v4): a companion that grows with your level and whose mood follows your streak. It can
// never die: a missed day makes it sleepy, a long gap makes it miss you, and finishing a day's
// Top 3 cheers it up again. Pure; content is src/data/pet.json.

import PET from "./data/pet.json" with { type: "json" };

export const SPECIES = PET.species;
export const COLORS = PET.colors;
export const STAGES = PET.stages;
export const NAME_MAX = PET.nameMax;

export const speciesInfo = (id) => SPECIES.find((s) => s.id === id) ?? SPECIES[0];
export const moodInfo = (id) => PET.moods.find((m) => m.id === id);

/** Growth stage from the player's level: egg → baby → young → adult → elder. */
export function stageFor(level) {
  let stage = STAGES[0];
  for (const s of STAGES) if (level >= s.minLevel) stage = s;
  return stage;
}

/**
 * Mood from recent days. `daysSinceTop3`: days since the Top 3 were last finished (0 = today,
 * null = never). `streak`: the current streak.
 */
export function moodFor({ daysSinceTop3, streak }) {
  if (daysSinceTop3 === 0 || streak >= 3) return "happy";
  if (daysSinceTop3 === null) return "curious";
  if (daysSinceTop3 === 1) return "content";
  if (daysSinceTop3 <= 3) return "sleepy";
  return "sad";
}

export function createPet({ name, species, color }) {
  const pet = { name: String(name ?? "").trim(), species, color };
  return isValidPet(pet) ? pet : null;
}

export function isValidPet(pet) {
  return (
    pet !== null && typeof pet === "object" &&
    typeof pet.name === "string" && pet.name.trim().length > 0 && pet.name.length <= NAME_MAX &&
    SPECIES.some((s) => s.id === pet.species) &&
    COLORS.includes(pet.color)
  );
}
