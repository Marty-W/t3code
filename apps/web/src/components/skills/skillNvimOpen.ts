import type { SkillCatalogItem } from "@t3tools/client-runtime/skills/types";
import { buildRemoteOpenUrl } from "@t3tools/contracts";
import { msg } from "gt-react";

import { toastManager } from "~/components/ui/toast";
import { m } from "~/i18n/messages";
import { openRemoteEditorUrl, type RemoteOpenState } from "~/remoteOpen";

export function resolveSkillActiveAbsolutePath(
  skill: SkillCatalogItem,
  activeFilePath: string | null,
): string {
  if (skill.workspace && activeFilePath) {
    const base = skill.workspace.cwd.replace(/[\\/]+$/, "");
    const relative = activeFilePath.replace(/^[\\/]+/, "");
    return `${base}/${relative}`;
  }
  const raw = skill.rawPath.trim();
  if (!raw) return "";
  if (/(?:^|[\\/])[^\\/]+\.md$/i.test(raw)) return raw;
  return `${raw.replace(/[\\/]+$/, "")}/SKILL.md`;
}

export function buildSkillNvimUrl(
  remoteOpenState: RemoteOpenState,
  absolutePath: string,
): string | null {
  if (!absolutePath) return null;
  if (remoteOpenState.mode === "remote-unavailable") return null;
  const base =
    remoteOpenState.mode === "remote-links"
      ? buildRemoteOpenUrl({
          editor: "zed",
          ...remoteOpenState.host,
          absolutePath,
        })
      : buildRemoteOpenUrl({
          editor: "zed",
          host: "localhost",
          absolutePath,
        });
  return base ? `${base}?mode=nvim` : null;
}

export async function launchSkillInNvim(input: {
  readonly url: string | null;
  readonly openUrl?: ((url: string) => Promise<boolean>) | undefined;
}): Promise<boolean> {
  if (!input.url) {
    toastManager.add({
      type: "error",
      title: m(msg("Could not open in nvim")),
      description: m(msg("No SSH or remote host is configured for this environment.")),
    });
    return false;
  }
  const launcher = input.openUrl ?? openRemoteEditorUrl;
  const opened = await launcher(input.url).then(
    (result) => result,
    () => false,
  );
  if (!opened) {
    toastManager.add({
      type: "error",
      title: m(msg("Could not open in nvim")),
    });
  }
  return opened;
}
