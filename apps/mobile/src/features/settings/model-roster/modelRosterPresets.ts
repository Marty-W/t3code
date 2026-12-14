import {
  parseRosterPresets,
  removeRosterPreset,
  upsertRosterPreset,
  type RosterPreset,
} from "@t3tools/client-runtime/model-roster";
import { File, Paths } from "expo-file-system";
import { writeFileAtomically } from "../../../lib/atomic-file";

const PRESETS_FILENAME = "model-roster-presets.json";

function presetsFile() {
  return new File(Paths.document, PRESETS_FILENAME);
}

export async function loadRosterPresets(): Promise<readonly RosterPreset[]> {
  try {
    const file = presetsFile();
    if (!file.exists) return [];
    return parseRosterPresets(await file.text());
  } catch {
    return [];
  }
}

export async function saveRosterPreset(
  current: readonly RosterPreset[],
  rawName: string,
  rows: Readonly<Record<string, string>>,
): Promise<readonly RosterPreset[]> {
  const merged = upsertRosterPreset(current, rawName, rows);
  if (merged === current) return current;
  await writeFileAtomically(presetsFile(), JSON.stringify(merged, null, 2));
  return merged;
}

export async function deleteRosterPreset(
  current: readonly RosterPreset[],
  name: string,
): Promise<readonly RosterPreset[]> {
  const remaining = removeRosterPreset(current, name);
  await writeFileAtomically(presetsFile(), JSON.stringify(remaining, null, 2));
  return remaining;
}
