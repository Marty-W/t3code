import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import {
  buildNewSkillDraftPrompt,
  pickNewSkillProject,
} from "@t3tools/client-runtime/skills/authoring";
import { resolveSkillChipTarget } from "@t3tools/client-runtime/skills/links";
import {
  DEFAULT_SKILL_LIST_FILTER,
  filterSkillsCatalog,
  formatSkillByteSummary,
  type SkillInvokeFilter,
  type SkillListFilter,
  type SkillOriginFilter,
  type SkillProviderFilter,
} from "@t3tools/client-runtime/skills/list-state";
import type {
  SkillCatalogItem,
  SkillCatalogProject,
  SkillCatalogSummary,
  SkillWorkspaceIo,
} from "@t3tools/client-runtime/skills/types";
import type {
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  ScopedProjectRef,
  ServerProvider,
} from "@t3tools/contracts";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { msg, useGT, useMessages } from "gt-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { isCommandPaletteOpen } from "~/commandPaletteBus";
import { TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR } from "~/components/chat/composerFocusRedirect";
import { useNavigateToMainApp } from "~/components/sidebar/mainAppLocation";
import { SidebarInset } from "~/components/ui/sidebar";
import { toastManager } from "~/components/ui/toast";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { useScratchProject } from "~/hooks/useScratchProject";
import { m } from "~/i18n/messages";
import { isEditableFocused } from "~/lib/editableFocus";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { useEnvironments, usePrimaryEnvironmentId } from "~/state/environments";
import { SkillDetailPane, type SkillDetailMode } from "./SkillDetailPane";
import type { SkillDiffFileContentsLoader } from "./SkillDiffDialog";
import { SkillsCatalogColumn, type SkillEnvironmentOption } from "./SkillsCatalogColumn";
import { useWebSkillsCatalog } from "./useWebSkillsCatalog";

export interface SkillsWorkspaceSearch {
  readonly env?: string | undefined;
  readonly skill?: string | undefined;
  readonly file?: string | undefined;
}

export interface SkillsCatalogViewData {
  readonly items: readonly SkillCatalogItem[];
  readonly summary: SkillCatalogSummary;
  readonly projects: readonly SkillCatalogProject[];
  readonly providers: readonly Pick<ServerProvider, "instanceId" | "displayName">[];
  readonly isLoading: boolean;
  readonly isRefreshing: boolean;
  readonly error: string | null;
  readonly refresh: () => void;
}

const READ_LINE_SCROLL_PX = 72;

export function SkillsWorkspaceView({
  activeEnvironmentId,
  connectedEnvironments,
  onSelectEnvironment,
  catalog,
  search,
  onNavigateSearch,
  onBack,
  onOpenNewThread,
  onOpenScratchProject,
  io,
  canReadFiles,
  loadDiffFileContents,
}: {
  readonly activeEnvironmentId: EnvironmentId | null;
  readonly connectedEnvironments: readonly SkillEnvironmentOption[];
  readonly onSelectEnvironment: (environmentId: EnvironmentId) => void;
  readonly catalog: SkillsCatalogViewData;
  readonly search: SkillsWorkspaceSearch;
  readonly onNavigateSearch: (next: SkillsWorkspaceSearch) => void;
  readonly onBack: () => void;
  readonly onOpenNewThread: (
    projectRef: ScopedProjectRef,
    options: { readonly prompt: string },
  ) => Promise<unknown>;
  readonly onOpenScratchProject?:
    | ((
        environmentId: EnvironmentId,
        failureTitle?: string,
      ) => Promise<{ readonly id: ProjectId } | null>)
    | undefined;
  readonly io?: SkillWorkspaceIo | null | undefined;
  readonly canReadFiles?: boolean | undefined;
  readonly loadDiffFileContents?: SkillDiffFileContentsLoader | undefined;
}) {
  const gt = useGT();
  const messages = useMessages();
  const view = useOwnerWindow();

  const [query, setQuery] = useState("");
  const [origin, setOrigin] = useState<SkillOriginFilter>(DEFAULT_SKILL_LIST_FILTER.origin);
  const [invoke, setInvoke] = useState<SkillInvokeFilter>(DEFAULT_SKILL_LIST_FILTER.invoke);
  const [chosenProvider, setChosenProvider] = useState<SkillProviderFilter>(
    DEFAULT_SKILL_LIST_FILTER.provider,
  );
  const [mode, setMode] = useState<SkillDetailMode>("read");

  const [selection, setSelection] = useState<{
    readonly syncedSearchSkill: string | undefined;
    readonly syncedSearchFile: string | undefined;
    readonly skillId: string | null;
    readonly filePath: string | null;
  }>({
    syncedSearchSkill: search.skill,
    syncedSearchFile: search.file,
    skillId: search.skill ?? null,
    filePath: search.file ?? null,
  });

  if (selection.syncedSearchSkill !== search.skill || selection.syncedSearchFile !== search.file) {
    setSelection({
      syncedSearchSkill: search.skill,
      syncedSearchFile: search.file,
      skillId: search.skill ?? null,
      filePath: search.file ?? null,
    });
  }

  const providerLabelById = new Map<ProviderInstanceId, string>(
    catalog.providers.map((entry) => [entry.instanceId, entry.displayName ?? entry.instanceId]),
  );
  const providerOptions = catalog.summary.byProvider.map((entry) => ({
    providerId: entry.providerId,
    label: providerLabelById.get(entry.providerId) ?? String(entry.providerId),
  }));
  const provider: SkillProviderFilter =
    catalog.summary.byProvider.find((entry) => entry.providerId === chosenProvider)?.providerId ??
    "all";

  const filter: SkillListFilter = { query, origin, invoke, provider };
  const filteredItems = filterSkillsCatalog(catalog.items, filter);
  const byteSummary = formatSkillByteSummary(catalog.summary, provider, messages);
  const activeProjects = catalog.projects.filter((project) => !project.archivedAt);

  const resolvedSelected = selection.skillId
    ? (filteredItems.find((item) => item.id === selection.skillId) ??
      resolveSkillChipTarget({
        skillId: selection.skillId,
        name: selection.skillId,
        catalogItems: filteredItems,
      }) ??
      catalog.items.find((item) => item.id === selection.skillId) ??
      resolveSkillChipTarget({
        skillId: selection.skillId,
        name: selection.skillId,
        catalogItems: catalog.items,
      }))
    : null;
  const selectedSkill = resolvedSelected ?? filteredItems[0] ?? null;
  const activeFilePath =
    resolvedSelected && selectedSkill?.id === resolvedSelected.id ? selection.filePath : null;

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const readScrollRef = useRef<HTMLDivElement | null>(null);
  const pendingGRef = useRef(false);

  const selectSkill = (item: SkillCatalogItem, initialFile?: string) => {
    setSelection((current) => ({
      ...current,
      skillId: item.id,
      filePath: initialFile ?? null,
    }));
    onNavigateSearch({
      ...(activeEnvironmentId ? { env: activeEnvironmentId } : {}),
      skill: item.id,
      ...(initialFile ? { file: initialFile } : {}),
    });
  };

  const handleActiveFileChange = (filePath: string) => {
    if (!selectedSkill) return;
    const isDefault = selectedSkill.workspace?.skillMdPath === filePath;
    setSelection((current) => ({
      ...current,
      skillId: selectedSkill.id,
      filePath: isDefault ? null : filePath,
    }));
    onNavigateSearch({
      ...(activeEnvironmentId ? { env: activeEnvironmentId } : {}),
      skill: selectedSkill.id,
      ...(isDefault ? {} : { file: filePath }),
    });
  };

  const handleEnvironmentSelect = (nextEnvironmentId: EnvironmentId) => {
    if (nextEnvironmentId === activeEnvironmentId) return;
    setChosenProvider("all");
    setSelection((current) => ({ ...current, skillId: null, filePath: null }));
    onSelectEnvironment(nextEnvironmentId);
  };

  const handleResetFilters = () => {
    setQuery(DEFAULT_SKILL_LIST_FILTER.query);
    setOrigin(DEFAULT_SKILL_LIST_FILTER.origin);
    setInvoke(DEFAULT_SKILL_LIST_FILTER.invoke);
    setChosenProvider(DEFAULT_SKILL_LIST_FILTER.provider);
  };

  const handleNewSkill = (preferredProjectId?: ProjectId) => {
    const project = pickNewSkillProject(activeProjects, preferredProjectId);
    if (!activeEnvironmentId || !project) return;
    const prompt = buildNewSkillDraftPrompt({ project });
    void onOpenNewThread(scopeProjectRef(activeEnvironmentId, project.id), { prompt });
  };

  const handleModeChange = (nextMode: SkillDetailMode) => {
    if (nextMode === "edit") {
      toastManager.add({
        id: "skills-edit-mode-pending",
        type: "info",
        title: m(msg("Edit mode is not available yet")),
        description: m(msg("Queue passage notes from Read view in the meantime.")),
      });
      setMode("read");
      return;
    }
    setMode("read");
  };

  const onWorkspaceKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing) return;
    if (isCommandPaletteOpen()) return;
    if (isEditableFocused(event.target)) {
      pendingGRef.current = false;
      return;
    }
    const doc = view.document;
    if (
      doc.querySelector(TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR) ||
      doc.querySelector("[data-skill-selection-toolbar]")
    ) {
      pendingGRef.current = false;
      return;
    }

    const readEl = readScrollRef.current;
    const isReadFocused =
      readEl !== null && doc.activeElement instanceof Node && readEl.contains(doc.activeElement);

    if (event.key === "Escape" && !event.metaKey && !event.ctrlKey && !event.altKey) {
      pendingGRef.current = false;
      event.preventDefault();
      onBack();
      return;
    }

    if (event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
      const lower = event.key.toLowerCase();
      if ((lower === "d" || lower === "u") && readEl) {
        pendingGRef.current = false;
        event.preventDefault();
        const delta = Math.max(120, Math.round(readEl.clientHeight / 2));
        readEl.scrollBy({ top: lower === "d" ? delta : -delta });
        return;
      }
    }

    if (event.metaKey || event.ctrlKey || event.altKey) {
      pendingGRef.current = false;
      return;
    }

    if (event.key === "/") {
      pendingGRef.current = false;
      event.preventDefault();
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
      return;
    }

    if (event.key === "Enter") {
      pendingGRef.current = false;
      const targetEl = event.target instanceof Element ? event.target : null;
      if (
        targetEl?.closest('button, a[href], [role="tab"], [role="menuitem"]') &&
        !targetEl.closest("[data-skill-row-id]")
      ) {
        return;
      }
      if (selectedSkill && readEl) {
        event.preventDefault();
        readEl.focus({ preventScroll: true });
      }
      return;
    }

    if (event.key === "g" && !event.shiftKey) {
      if (pendingGRef.current) {
        pendingGRef.current = false;
        event.preventDefault();
        readEl?.scrollTo({ top: 0 });
        return;
      }
      pendingGRef.current = true;
      event.preventDefault();
      return;
    }

    pendingGRef.current = false;

    if (event.key === "G") {
      if (readEl) {
        event.preventDefault();
        readEl.scrollTo({ top: readEl.scrollHeight });
      }
      return;
    }

    if (event.key === "j" || event.key === "k") {
      event.preventDefault();
      const direction = event.key === "j" ? 1 : -1;
      if (isReadFocused && readEl) {
        readEl.scrollBy({ top: direction * READ_LINE_SCROLL_PX });
        return;
      }
      if (filteredItems.length === 0) return;
      const currentIndex = selectedSkill
        ? filteredItems.findIndex((item) => item.id === selectedSkill.id)
        : -1;
      const nextIndex =
        currentIndex < 0
          ? 0
          : Math.max(0, Math.min(filteredItems.length - 1, currentIndex + direction));
      const nextItem = filteredItems[nextIndex];
      if (nextItem && nextItem.id !== selectedSkill?.id) {
        selectSkill(nextItem);
      }
      return;
    }

    if (event.key === "r" && !event.shiftKey) {
      event.preventDefault();
      handleModeChange("read");
      return;
    }

    if (event.key === "e" && !event.shiftKey) {
      event.preventDefault();
      handleModeChange("edit");
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Registers vim-style navigation shortcuts on the active window while the Skills workspace is mounted.
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onWorkspaceKeyDown(event);
    view.addEventListener("keydown", listener);
    return () => view.removeEventListener("keydown", listener);
  }, [view]);

  return (
    <SidebarInset
      aria-label={gt`Skills workspace`}
      data-skills-workspace=""
      className="h-dvh min-h-0 overflow-hidden"
    >
      <div className="flex h-full min-h-0 min-w-0 flex-1 overflow-hidden">
        <SkillsCatalogColumn
          environmentId={activeEnvironmentId}
          connectedEnvironments={connectedEnvironments}
          onSelectEnvironment={handleEnvironmentSelect}
          items={filteredItems}
          totalCatalogCount={catalog.items.length}
          selectedSkillId={selectedSkill?.id ?? null}
          onSelectSkill={(item) => selectSkill(item)}
          query={query}
          onQueryChange={setQuery}
          origin={origin}
          onOriginChange={setOrigin}
          invoke={invoke}
          onInvokeChange={setInvoke}
          provider={provider}
          onProviderChange={setChosenProvider}
          providers={providerOptions}
          providerLabelById={providerLabelById}
          byteSummaryLabel={byteSummary.label}
          isLoading={catalog.isLoading}
          isRefreshing={catalog.isRefreshing}
          error={catalog.error}
          onRefresh={catalog.refresh}
          onResetFilters={handleResetFilters}
          onNewSkill={() => handleNewSkill()}
          canCreateSkill={activeEnvironmentId !== null && activeProjects.length > 0}
          onBack={onBack}
          searchInputRef={searchInputRef}
        />

        <SkillDetailPane
          environmentId={activeEnvironmentId}
          skill={selectedSkill}
          catalogItems={catalog.items}
          catalogIsLoading={catalog.isLoading}
          catalogError={catalog.error}
          onRefreshCatalog={catalog.refresh}
          projects={catalog.projects}
          initialFilePath={activeFilePath}
          mode={mode}
          onModeChange={handleModeChange}
          onSelectSkill={selectSkill}
          onActiveFileChange={handleActiveFileChange}
          onNewSkill={() => handleNewSkill()}
          canCreateSkill={activeEnvironmentId !== null && activeProjects.length > 0}
          readScrollRef={readScrollRef}
          io={io}
          canReadFiles={canReadFiles}
          onOpenNewThread={onOpenNewThread}
          onOpenScratchProject={onOpenScratchProject}
          loadDiffFileContents={loadDiffFileContents}
        />
      </div>
    </SidebarInset>
  );
}

export function SkillsWorkspacePage() {
  const navigate = useNavigate({ from: "/skills" });
  const search = useSearch({ from: "/_chat/skills" });
  const navigateToMainApp = useNavigateToMainApp();
  const handleNewThread = useNewThreadHandler();
  const { openScratchProject } = useScratchProject();
  const { environments } = useEnvironments();
  const primaryEnvironmentId = usePrimaryEnvironmentId();

  const connectedEnvironments = environments
    .filter((entry) => entry.connection.phase === "connected")
    .map((entry) => ({ environmentId: entry.environmentId, label: entry.label }));

  const [chosenEnvironmentId, setChosenEnvironmentId] = useState<EnvironmentId | null>(null);
  const activeEnvironment =
    connectedEnvironments.find((entry) => entry.environmentId === chosenEnvironmentId) ??
    connectedEnvironments.find((entry) => entry.environmentId === search.env) ??
    connectedEnvironments.find((entry) => entry.environmentId === primaryEnvironmentId) ??
    connectedEnvironments[0] ??
    null;
  const activeEnvironmentId = activeEnvironment?.environmentId ?? null;
  const catalog = useWebSkillsCatalog(activeEnvironmentId);

  return (
    <SkillsWorkspaceView
      activeEnvironmentId={activeEnvironmentId}
      connectedEnvironments={connectedEnvironments}
      onSelectEnvironment={(nextEnvironmentId) => {
        setChosenEnvironmentId(nextEnvironmentId);
        void navigate({ search: { env: nextEnvironmentId }, replace: true });
      }}
      catalog={catalog}
      search={search}
      onNavigateSearch={(next) => {
        void navigate({ search: next, replace: true });
      }}
      onBack={() => {
        void navigateToMainApp();
      }}
      onOpenNewThread={handleNewThread}
      onOpenScratchProject={openScratchProject}
    />
  );
}
