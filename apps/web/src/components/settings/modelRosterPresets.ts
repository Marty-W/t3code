import {
  parseRosterPresets,
  removeRosterPreset,
  upsertRosterPreset,
  type RosterPreset,
} from "@t3tools/client-runtime/model-roster";
import * as Schema from "effect/Schema";

import { useLocalStorage } from "../../hooks/useLocalStorage";

export const MODEL_ROSTER_PRESETS_STORAGE_KEY = "t3code:model-roster-presets:v1";

const EMPTY_RAW_PRESETS: unknown = [];

export function useModelRosterPresets() {
  const [raw, setRaw] = useLocalStorage<unknown, unknown>(
    MODEL_ROSTER_PRESETS_STORAGE_KEY,
    EMPTY_RAW_PRESETS,
    Schema.Unknown,
  );
  const presets: readonly RosterPreset[] = parseRosterPresets(raw);

  const savePreset = (name: string, rows: Readonly<Record<string, string>>) => {
    setRaw((current: unknown) => [...upsertRosterPreset(parseRosterPresets(current), name, rows)]);
  };

  const deletePreset = (name: string) => {
    setRaw((current: unknown) => [...removeRosterPreset(parseRosterPresets(current), name)]);
  };

  return { presets, savePreset, deletePreset };
}
