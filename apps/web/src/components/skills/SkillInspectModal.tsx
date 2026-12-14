import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { resolveSkillWorkspace } from "@t3tools/client-runtime/skills/catalog";
import { utf8ByteLength } from "@t3tools/client-runtime/skills/frontmatter";
import { resolveSkillChipTarget } from "@t3tools/client-runtime/skills/links";
import { resolveSkillForThreadWorkspace } from "@t3tools/client-runtime/skills/thread-drawer";
import type {
  SkillCatalogItem,
  SkillCatalogProject,
  SkillCatalogProvider,
  SkillCatalogSummary,
  SkillWorkspaceIo,
} from "@t3tools/client-runtime/skills/types";
import type {
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  ScopedProjectRef,
  ScopedThreadRef,
} from "@t3tools/contracts";
import { fileBasename, normalizeProjectPathForDispatch } from "@t3tools/shared/path";
import { Atom } from "effect/reactivity";
import { useGT } from "gt-react";
import { XIcon } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

import { isCommandPaletteOpen } from "~/commandPaletteBus";
import { composerFloatingLayerProps } from "~/components/chat/composerEventScope";
import { registerChatOverlay } from "~/components/chat/threadOverlayRetention";
import { Button } from "~/components/ui/button";
import { Dialog, DialogClose, DialogPopup, DialogTitle } from "~/components/ui/dialog";
import { isContextMenuOpen } from "~/contextMenuFallback";
import { isEditableFocused } from "~/lib/editableFocus";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { useRemoteOpenState, type RemoteOpenState } from "~/remoteOpen";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { SkillDetailPane, type SkillDetailMode } from "./SkillDetailPane";
import type { SkillDiffFileContentsLoader } from "./SkillDiffDialog";
import {
  buildSkillNvimUrl,
  launchSkillInNvim,
  resolveSkillActiveAbsolutePath,
} from "./skillNvimOpen";
import { useWebSkillsCatalog } from "./useWebSkillsCatalog";

export interface SkillInspectModalTarget {
  readonly threadRef: ScopedThreadRef;
  readonly skillId?: string | undefined;
  readonly skillName?: string | undefined;
  readonly skillPath?: string | undefined;
  readonly skillDescription?: string | null | undefined;
  readonly initialSkill?: SkillCatalogItem | undefined;
  readonly initialFilePath?: string | null | undefined;
  readonly initialMode?: SkillDetailMode | undefined;
}

export interface SkillInspectModalCatalogData {
  readonly items: readonly SkillCatalogItem[];
  readonly summary: SkillCatalogSummary;
  readonly projects: readonly SkillCatalogProject[];
  readonly providers: readonly SkillCatalogProvider[];
  readonly isLoading: boolean;
  readonly error: string | null;
  readonly refresh: () => void;
}

type SkillInspectModalState = {
  readonly threadKey: string;
  readonly target: SkillInspectModalTarget;
} | null;

const skillInspectModalAtom = Atom.make<SkillInspectModalState>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("chat:skill-inspect-modal"),
);

export function openSkillInspectModal(target: SkillInspectModalTarget): void {
  appAtomRegistry.set(skillInspectModalAtom, {
    threadKey: scopedThreadKey(target.threadRef),
    target,
  });
}

function closeSkillInspectModal(): void {
  appAtomRegistry.set(skillInspectModalAtom, null);
}

function subscribeSkillInspectModal(listener: () => void): () => void {
  return appAtomRegistry.subscribe(skillInspectModalAtom, listener);
}

function getSkillInspectModalState(): SkillInspectModalState {
  return appAtomRegistry.get(skillInspectModalAtom);
}

registerChatOverlay((shown) => {
  const current = appAtomRegistry.get(skillInspectModalAtom);
  if (current !== null && !shown(current.threadKey)) closeSkillInspectModal();
});

function isEditableKeyboardEvent(event: KeyboardEvent, doc: Document): boolean {
  if (isEditableFocused(event.target) || isEditableFocused(doc.activeElement)) {
    return true;
  }
  for (const node of event.composedPath()) {
    if (isEditableFocused(node)) return true;
  }
  return false;
}

function hasNestedOpenOverlay(doc: Document, selfPopup: HTMLElement | null): boolean {
  if (doc.querySelector("[data-skill-selection-toolbar]")) return true;
  for (const popup of doc.querySelectorAll(
    '[data-slot="dialog-popup"], [data-slot="alert-dialog-popup"], [data-slot="menu-popup"], [data-slot="popover-popup"], [data-slot="select-popup"]',
  )) {
    if (selfPopup && popup === selfPopup) continue;
    if (popup.hasAttribute("data-open")) return true;
  }
  return false;
}

function buildFallbackSkillItem(input: {
  readonly target: SkillInspectModalTarget;
  readonly projects: readonly SkillCatalogProject[];
  readonly projectId: ProjectId | null;
  readonly threadCwd: string | null;
}): SkillCatalogItem {
  const { target, projects, projectId, threadCwd } = input;
  const rawPath = target.skillPath?.trim() ?? "";
  const description = target.skillDescription?.trim() ?? "";
  const name =
    target.skillName?.trim() ||
    (rawPath ? fileBasename(rawPath.replace(/[/\\]SKILL\.md$/i, "")) : "skill");
  const roots = [
    ...(threadCwd && projectId
      ? [
          {
            projectId,
            cwd: normalizeProjectPathForDispatch(threadCwd),
            kind: "worktree" as const,
          },
        ]
      : []),
    ...projects.map((project) => ({
      projectId: project.id,
      cwd: normalizeProjectPathForDispatch(project.workspaceRoot),
      kind: "workspace-root" as const,
    })),
  ];
  const workspace = rawPath ? resolveSkillWorkspace(rawPath, roots) : null;
  return {
    id: target.skillId ?? (rawPath ? `path:${rawPath}` : `name:${name}`),
    name,
    description,
    rawPath,
    origin: "external",
    invoke: "auto",
    descBytes: utf8ByteLength(description),
    enabled: true,
    providers: [],
    workspace,
  };
}

function SkillInspectModalContent({
  environmentId,
  target,
  catalog,
  projectId,
  threadCwd,
  providerId,
  onClose,
  onFocusComposer,
  io,
  canReadFiles,
  onOpenNewThread,
  onOpenScratchProject,
  onOpenInNvim,
  remoteOpenState: remoteOpenStateOverride,
  loadDiffFileContents,
}: {
  readonly environmentId: EnvironmentId;
  readonly target: SkillInspectModalTarget;
  readonly catalog: SkillInspectModalCatalogData;
  readonly projectId: ProjectId | null;
  readonly threadCwd: string | null;
  readonly providerId: ProviderInstanceId | null;
  readonly onClose: () => void;
  readonly onFocusComposer?: (() => void) | undefined;
  readonly io?: SkillWorkspaceIo | null | undefined;
  readonly canReadFiles?: boolean | undefined;
  readonly onOpenNewThread?:
    | ((projectRef: ScopedProjectRef, options: { readonly prompt: string }) => Promise<unknown>)
    | undefined;
  readonly onOpenScratchProject?:
    | ((
        environmentId: EnvironmentId,
        failureTitle?: string,
      ) => Promise<{ readonly id: ProjectId } | null>)
    | undefined;
  readonly onOpenInNvim?: ((url: string) => Promise<boolean>) | undefined;
  readonly remoteOpenState?: RemoteOpenState | undefined;
  readonly loadDiffFileContents?: SkillDiffFileContentsLoader | undefined;
}) {
  const gt = useGT();
  const view = useOwnerWindow();
  const detectedRemoteOpenState = useRemoteOpenState(environmentId);
  const remoteOpenState = remoteOpenStateOverride ?? detectedRemoteOpenState;
  const popupRef = useRef<HTMLDivElement | null>(null);
  const readScrollRef = useRef<HTMLDivElement | null>(null);

  const [mode, setMode] = useState<SkillDetailMode>(target.initialMode ?? "read");
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [selectedOverride, setSelectedOverride] = useState<{
    readonly skill: SkillCatalogItem;
    readonly filePath: string | null;
  } | null>(null);
  const [activeFilePath, setActiveFilePath] = useState<string | null>(
    target.initialFilePath ?? null,
  );

  const resolvedFromCatalog = resolveSkillChipTarget({
    catalogItems: catalog.items,
    skillId: target.skillId ?? target.initialSkill?.id,
    name: target.skillName ?? target.initialSkill?.name,
    path: target.skillPath ?? target.initialSkill?.rawPath,
    preferredProjectId: projectId,
  });
  const baseSkill =
    selectedOverride?.skill ??
    resolvedFromCatalog ??
    target.initialSkill ??
    buildFallbackSkillItem({
      target,
      projects: catalog.projects,
      projectId,
      threadCwd,
    });
  const activeSkill =
    projectId !== null
      ? resolveSkillForThreadWorkspace({
          skill: baseSkill,
          providers: catalog.providers,
          providerId,
          projectId,
          threadCwd,
        })
      : baseSkill;
  const initialFilePath = selectedOverride ? selectedOverride.filePath : target.initialFilePath;

  const close = () => {
    flushSync(onClose);
    onFocusComposer?.();
  };

  const handleModeChange = (nextMode: SkillDetailMode) => {
    if (nextMode === "edit" && !activeSkill.workspace) return;
    setMode(nextMode);
  };

  const handleKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing) return;
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    if (isCommandPaletteOpen() || isContextMenuOpen()) return;
    const doc = view.document;
    if (isEditableKeyboardEvent(event, doc)) return;
    if (hasNestedOpenOverlay(doc, popupRef.current)) return;

    if (event.key === "r") {
      event.preventDefault();
      handleModeChange("read");
      return;
    }
    if (event.key === "e") {
      if (!activeSkill.workspace) return;
      event.preventDefault();
      handleModeChange("edit");
      return;
    }
    if (event.key === "o") {
      event.preventDefault();
      const absolutePath = resolveSkillActiveAbsolutePath(
        activeSkill,
        activeFilePath ?? initialFilePath ?? activeSkill.workspace?.skillMdPath ?? null,
      );
      const url = buildSkillNvimUrl(remoteOpenState, absolutePath);
      void launchSkillInNvim({ url, openUrl: onOpenInNvim });
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Registers modal-scoped r/e/o shortcuts on the owning window while the skill inspect dialog is open.
  useEffect(() => {
    const listener = (event: KeyboardEvent) => handleKeyDown(event);
    view.addEventListener("keydown", listener);
    return () => view.removeEventListener("keydown", listener);
  }, [view]);

  return (
    <Dialog
      open
      onOpenChange={(nextOpen, eventDetails) => {
        if (nextOpen) return;
        if (eventDetails.reason === "escape-key") {
          if (isContextMenuOpen() || hasNestedOpenOverlay(view.document, popupRef.current)) {
            eventDetails.cancel();
            return;
          }
        }
        close();
      }}
    >
      <DialogPopup
        ref={popupRef}
        {...composerFloatingLayerProps}
        showCloseButton={false}
        bottomStickOnMobile={false}
        finalFocus={false}
        data-skill-inspect-modal=""
        className="flex h-[min(88dvh,860px)] w-[min(92vw,1100px)] max-w-5xl flex-col overflow-hidden"
      >
        <DialogTitle className="sr-only">{activeSkill.name}</DialogTitle>
        <SkillDetailPane
          environmentId={environmentId}
          skill={activeSkill}
          catalogItems={catalog.items}
          totalAutoDescBytes={catalog.summary.totalAutoDescBytes}
          catalogIsLoading={catalog.isLoading}
          catalogError={catalog.error}
          onRefreshCatalog={() => {
            catalog.refresh();
            setRefreshNonce((value) => value + 1);
          }}
          projects={catalog.projects}
          initialFilePath={initialFilePath}
          mode={mode}
          onModeChange={handleModeChange}
          headerActions={
            <DialogClose
              render={
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={gt({ context: "button, closes the dialog" })`Close`}
                />
              }
            >
              <XIcon />
            </DialogClose>
          }
          onSelectSkill={(nextSkill, nextFile) => {
            setSelectedOverride({ skill: nextSkill, filePath: nextFile ?? null });
            setActiveFilePath(nextFile ?? null);
          }}
          onActiveFileChange={setActiveFilePath}
          readScrollRef={readScrollRef}
          refreshNonce={refreshNonce}
          io={io}
          canReadFiles={canReadFiles}
          onOpenNewThread={onOpenNewThread}
          onOpenScratchProject={onOpenScratchProject}
          onOpenInNvim={onOpenInNvim}
          remoteOpenState={remoteOpenStateOverride}
          loadDiffFileContents={loadDiffFileContents}
        />
      </DialogPopup>
    </Dialog>
  );
}

function SkillInspectModal(props: {
  readonly environmentId: EnvironmentId;
  readonly target: SkillInspectModalTarget;
  readonly projectId: ProjectId | null;
  readonly threadCwd: string | null;
  readonly providerId: ProviderInstanceId | null;
  readonly onClose: () => void;
  readonly onFocusComposer?: (() => void) | undefined;
  readonly catalog?: SkillInspectModalCatalogData | undefined;
  readonly io?: SkillWorkspaceIo | null | undefined;
  readonly canReadFiles?: boolean | undefined;
  readonly onOpenNewThread?:
    | ((projectRef: ScopedProjectRef, options: { readonly prompt: string }) => Promise<unknown>)
    | undefined;
  readonly onOpenScratchProject?:
    | ((
        environmentId: EnvironmentId,
        failureTitle?: string,
      ) => Promise<{ readonly id: ProjectId } | null>)
    | undefined;
  readonly onOpenInNvim?: ((url: string) => Promise<boolean>) | undefined;
  readonly remoteOpenState?: RemoteOpenState | undefined;
  readonly loadDiffFileContents?: SkillDiffFileContentsLoader | undefined;
}) {
  const loadedCatalog = useWebSkillsCatalog(props.catalog ? null : props.environmentId);
  const catalog = props.catalog ?? loadedCatalog;
  return <SkillInspectModalContent {...props} catalog={catalog} />;
}

export function SkillInspectModalHost({
  threadKey,
  environmentId,
  projectId,
  threadCwd,
  providerId,
  onFocusComposer,
  catalog,
  io,
  canReadFiles,
  onOpenNewThread,
  onOpenScratchProject,
  onOpenInNvim,
  remoteOpenState,
  loadDiffFileContents,
}: {
  readonly threadKey: string;
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId | null;
  readonly threadCwd: string | null;
  readonly providerId: ProviderInstanceId | null;
  readonly onFocusComposer?: (() => void) | undefined;
  readonly catalog?: SkillInspectModalCatalogData | undefined;
  readonly io?: SkillWorkspaceIo | null | undefined;
  readonly canReadFiles?: boolean | undefined;
  readonly onOpenNewThread?:
    | ((projectRef: ScopedProjectRef, options: { readonly prompt: string }) => Promise<unknown>)
    | undefined;
  readonly onOpenScratchProject?:
    | ((
        environmentId: EnvironmentId,
        failureTitle?: string,
      ) => Promise<{ readonly id: ProjectId } | null>)
    | undefined;
  readonly onOpenInNvim?: ((url: string) => Promise<boolean>) | undefined;
  readonly remoteOpenState?: RemoteOpenState | undefined;
  readonly loadDiffFileContents?: SkillDiffFileContentsLoader | undefined;
}) {
  const state = useSyncExternalStore(
    subscribeSkillInspectModal,
    getSkillInspectModalState,
    getSkillInspectModalState,
  );
  if (state?.threadKey !== threadKey) return null;
  const targetKey = `${state.target.skillId ?? ""}:${state.target.skillName ?? ""}:${state.target.skillPath ?? ""}:${state.target.initialFilePath ?? ""}`;
  return (
    <SkillInspectModal
      key={targetKey}
      environmentId={environmentId}
      target={state.target}
      projectId={projectId}
      threadCwd={threadCwd}
      providerId={providerId}
      onClose={closeSkillInspectModal}
      onFocusComposer={onFocusComposer}
      catalog={catalog}
      io={io}
      canReadFiles={canReadFiles}
      onOpenNewThread={onOpenNewThread}
      onOpenScratchProject={onOpenScratchProject}
      onOpenInNvim={onOpenInNvim}
      remoteOpenState={remoteOpenState}
      loadDiffFileContents={loadDiffFileContents}
    />
  );
}
