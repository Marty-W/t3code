import { File, Paths } from "expo-file-system";
import { writeFileAtomically } from "../../../lib/atomic-file";
import { validatePresetName, type RosterPreset } from "./modelRoster";

const PRESETS_FILENAME = "model-roster-presets.json";
const MAX_PRESETS = 50;

function presetsFile() {
  return new File(Paths.document, PRESETS_FILENAME);
}

function sortPresets(presets: readonly RosterPreset[]) {
  return [...presets].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function loadRosterPresets(): Promise<readonly RosterPreset[]> {
  try {
    const file = presetsFile();
    if (!file.exists) return [];
    const raw = JSON.parse(await file.text()) as unknown;
    if (!Array.isArray(raw)) return [];
    const valid: RosterPreset[] = [];
    for (const item of raw) {
      if (!item || typeof item !== "object") continue;
      const record = item as Record<string, unknown>;
      if (
        typeof record.name === "string" &&
        typeof record.updatedAt === "string" &&
        record.rows &&
        typeof record.rows === "object" &&
        !Array.isArray(record.rows)
      ) {
        const rows = Object.fromEntries(
          Object.entries(record.rows as Record<string, unknown>).filter(
            (entry): entry is [string, string] => typeof entry[1] === "string",
          ),
        );
        valid.push({ name: record.name, updatedAt: record.updatedAt, rows });
      }
    }
    return sortPresets(valid);
  } catch {
    return [];
  }
}

export async function saveRosterPreset(
  current: readonly RosterPreset[],
  rawName: string,
  rows: Readonly<Record<string, string>>,
): Promise<readonly RosterPreset[]> {
  const name = validatePresetName(rawName);
  if (!name) return current;
  const next: RosterPreset = { name, updatedAt: new Date().toISOString(), rows };
  const merged = sortPresets([
    next,
    ...current.filter((item) => item.name.toLowerCase() !== name.toLowerCase()),
  ]).slice(0, MAX_PRESETS);
  await writeFileAtomically(presetsFile(), JSON.stringify(merged, null, 2));
  return merged;
}

export async function deleteRosterPreset(
  current: readonly RosterPreset[],
  name: string,
): Promise<readonly RosterPreset[]> {
  const remaining = current.filter((item) => item.name !== name);
  await writeFileAtomically(presetsFile(), JSON.stringify(remaining, null, 2));
  return remaining;
}
