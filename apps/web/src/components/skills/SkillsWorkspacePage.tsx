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
import { useGT, useMessages } from "gt-react";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";

import { isCommandPaletteOpen } from "~/commandPaletteBus";
import { TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR } from "~/components/chat/composerFocusRedirect";
import { useNavigateToMainApp } from "~/components/sidebar/mainAppLocation";
import { SidebarInset } from "~/components/ui/sidebar";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { useScratchProject } from "~/hooks/useScratchProject";
import { isEditableFocused } from "~/lib/editableFocus";
import { observeResize } from "~/lib/observeResize";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { useRemoteOpenState, type RemoteOpenState } from "~/remoteOpen";
import { useEnvironments, usePrimaryEnvironmentId } from "~/state/environments";
import { SkillDetailPane, type SkillDetailMode } from "./SkillDetailPane";
import type { SkillDiffFileContentsLoader } from "./SkillDiffDialog";
import {
  buildSkillNvimUrl,
  launchSkillInNvim,
  resolveSkillActiveAbsolutePath,
} from "./skillNvimOpen";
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

function isEditableKeyboardEvent(event: KeyboardEvent, doc: Document): boolean {
  if (isEditableFocused(event.target) || isEditableFocused(doc.activeElement)) {
    return true;
  }
  for (const node of event.composedPath()) {
    if (isEditableFocused(node)) return true;
  }
  return false;
}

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
  onOpenInNvim,
  remoteOpenState: remoteOpenStateOverride,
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
  readonly onOpenInNvim?: ((url: string) => Promise<boolean>) | undefined;
  readonly remoteOpenState?: RemoteOpenState | undefined;
  readonly io?: SkillWorkspaceIo | null | undefined;
  readonly canReadFiles?: boolean | undefined;
  readonly loadDiffFileContents?: SkillDiffFileContentsLoader | undefined;
}) {
  const gt = useGT();
  const messages = useMessages();
  const view = useOwnerWindow();
  const detectedRemoteOpenState = useRemoteOpenState(activeEnvironmentId);
  const remoteOpenState = remoteOpenStateOverride ?? detectedRemoteOpenState;

  const [query, setQuery] = useState("");
  const [origin, setOrigin] = useState<SkillOriginFilter>(DEFAULT_SKILL_LIST_FILTER.origin);
  const [invoke, setInvoke] = useState<SkillInvokeFilter>(DEFAULT_SKILL_LIST_FILTER.invoke);
  const [chosenProvider, setChosenProvider] = useState<SkillProviderFilter>(
    DEFAULT_SKILL_LIST_FILTER.provider,
  );
  const [mode, setMode] = useState<SkillDetailMode>("read");
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [isNarrow, setIsNarrow] = useState(false);
  const [narrowPane, setNarrowPane] = useState<"catalog" | "detail">("detail");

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
      }))
    : null;
  const selectedSkill = resolvedSelected ?? filteredItems[0] ?? null;
  const activeFilePath =
    resolvedSelected && selectedSkill?.id === resolvedSelected.id ? selection.filePath : null;

  const workspaceContainerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const readScrollRef = useRef<HTMLDivElement | null>(null);
  const activePaneRef = useRef<"catalog" | "read">("catalog");
  const pendingGRef = useRef(false);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Measures the workspace container via observeResize to switch between two-column and single-pane layouts on narrow viewports.
  useLayoutEffect(() => {
    const node = workspaceContainerRef.current;
    if (!node) return;
    const measure = () => {
      const width = node.clientWidth;
      if (width > 0) {
        setIsNarrow(width < 768);
      }
    };
    measure();
    return observeResize(node, measure);
  }, []);

  const handleRefresh = () => {
    catalog.refresh();
    setRefreshNonce((value) => value + 1);
  };

  const selectSkill = (
    item: SkillCatalogItem,
    initialFile?: string,
    options?: { readonly openDetailOnNarrow?: boolean },
  ) => {
    if (!filteredItems.some((entry) => entry.id === item.id)) {
      setQuery(DEFAULT_SKILL_LIST_FILTER.query);
      setOrigin(DEFAULT_SKILL_LIST_FILTER.origin);
      setInvoke(DEFAULT_SKILL_LIST_FILTER.invoke);
      setChosenProvider(DEFAULT_SKILL_LIST_FILTER.provider);
    }
    setSelection((current) => ({
      ...current,
      skillId: item.id,
      filePath: initialFile ?? null,
    }));
    if (options?.openDetailOnNarrow) {
      setNarrowPane("detail");
    }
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
    if (nextMode === "edit" && !selectedSkill?.workspace) return;
    setMode(nextMode);
  };

  const focusReadPane = () => {
    activePaneRef.current = "read";
    if (isNarrow) {
      setNarrowPane("detail");
      view.requestAnimationFrame(() => {
        readScrollRef.current?.focus({ preventScroll: true });
      });
      return;
    }
    readScrollRef.current?.focus({ preventScroll: true });
  };

  const handleSearchSubmit = () => {
    const target = selectedSkill ?? filteredItems[0] ?? null;
    if (!target) return;
    if (target.id !== selection.skillId) {
      selectSkill(target, undefined, { openDetailOnNarrow: true });
    }
    focusReadPane();
  };

  const moveCatalogBy = (delta: number) => {
    if (filteredItems.length === 0) return;
    const currentIndex = selectedSkill
      ? filteredItems.findIndex((item) => item.id === selectedSkill.id)
      : -1;
    const nextIndex =
      currentIndex < 0 ? 0 : Math.max(0, Math.min(filteredItems.length - 1, currentIndex + delta));
    const nextItem = filteredItems[nextIndex];
    if (nextItem && nextItem.id !== selectedSkill?.id) {
      selectSkill(nextItem);
    }
  };

  const onWorkspaceKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing) return;
    if (isCommandPaletteOpen()) return;
    const doc = view.document;
    if (isEditableKeyboardEvent(event, doc)) {
      pendingGRef.current = false;
      return;
    }
    if (
      doc.querySelector(TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR) ||
      doc.querySelector("[data-skill-selection-toolbar]")
    ) {
      pendingGRef.current = false;
      return;
    }

    const readEl = readScrollRef.current;
    const listEl = listScrollRef.current;
    const isReadActive =
      activePaneRef.current === "read" ||
      (readEl !== null && doc.activeElement instanceof Node && readEl.contains(doc.activeElement));

    if (event.key === "Escape" && !event.metaKey && !event.ctrlKey && !event.altKey) {
      pendingGRef.current = false;
      event.preventDefault();
      onBack();
      return;
    }

    if (event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
      const lower = event.key.toLowerCase();
      if (lower === "d" || lower === "u") {
        pendingGRef.current = false;
        event.preventDefault();
        const direction = lower === "d" ? 1 : -1;
        if (isReadActive) {
          if (readEl) {
            const delta = Math.max(120, Math.round(readEl.clientHeight / 2));
            readEl.scrollBy({ top: direction * delta });
          }
          return;
        }
        if (listEl) {
          const halfPagePx = Math.max(120, Math.round(listEl.clientHeight / 2));
          listEl.scrollBy({ top: direction * halfPagePx });
          const avgRowHeight =
            filteredItems.length > 0 ? Math.max(1, listEl.scrollHeight / filteredItems.length) : 64;
          const rowStep = Math.max(1, Math.floor(halfPagePx / avgRowHeight));
          moveCatalogBy(direction * rowStep);
        } else {
          moveCatalogBy(direction * 5);
        }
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
      activePaneRef.current = "catalog";
      if (isNarrow) {
        setNarrowPane("catalog");
        view.requestAnimationFrame(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        });
      } else {
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
      return;
    }

    if (event.key === "Enter") {
      pendingGRef.current = false;
      const targetEl = event.target instanceof Element ? event.target : null;
      const rowEl = targetEl?.closest<HTMLElement>("[data-skill-row-id]") ?? null;
      if (targetEl?.closest('button, a[href], [role="tab"], [role="menuitem"]') && !rowEl) {
        return;
      }
      const focusedItem = rowEl
        ? (filteredItems.find((item) => item.id === rowEl.dataset.skillRowId) ?? null)
        : null;
      const targetSkill = focusedItem ?? selectedSkill;
      if (targetSkill) {
        event.preventDefault();
        if (focusedItem && focusedItem.id !== selectedSkill?.id) {
          selectSkill(focusedItem, undefined, { openDetailOnNarrow: true });
        }
        focusReadPane();
      }
      return;
    }

    if (event.key === "g" && !event.shiftKey) {
      if (pendingGRef.current) {
        pendingGRef.current = false;
        event.preventDefault();
        if (isReadActive) {
          readEl?.scrollTo({ top: 0 });
        } else {
          listEl?.scrollTo({ top: 0 });
          const first = filteredItems[0];
          if (first && first.id !== selectedSkill?.id) {
            selectSkill(first);
          }
        }
        return;
      }
      pendingGRef.current = true;
      event.preventDefault();
      return;
    }

    pendingGRef.current = false;

    if (event.key === "G") {
      event.preventDefault();
      if (isReadActive) {
        readEl?.scrollTo({ top: readEl.scrollHeight });
      } else {
        const last = filteredItems[filteredItems.length - 1];
        if (last && last.id !== selectedSkill?.id) {
          selectSkill(last);
        }
        listEl?.scrollTo({ top: listEl.scrollHeight });
      }
      return;
    }

    if (event.key === "j" || event.key === "k") {
      event.preventDefault();
      const direction = event.key === "j" ? 1 : -1;
      if (isReadActive) {
        readEl?.scrollBy({ top: direction * READ_LINE_SCROLL_PX });
        return;
      }
      moveCatalogBy(direction);
      return;
    }

    if (event.key === "r" && !event.shiftKey) {
      event.preventDefault();
      handleModeChange("read");
      return;
    }

    if (event.key === "e" && !event.shiftKey) {
      if (!selectedSkill?.workspace) return;
      event.preventDefault();
      handleModeChange("edit");
      return;
    }

    if (event.key === "o" && !event.shiftKey) {
      if (!selectedSkill || !activeEnvironmentId) return;
      event.preventDefault();
      const absolutePath = resolveSkillActiveAbsolutePath(
        selectedSkill,
        activeFilePath ?? selectedSkill.workspace?.skillMdPath ?? null,
      );
      const url = buildSkillNvimUrl(remoteOpenState, absolutePath);
      void launchSkillInNvim({ url, openUrl: onOpenInNvim });
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Registers vim-style navigation shortcuts on the active window while the Skills workspace is mounted.
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onWorkspaceKeyDown(event);
    view.addEventListener("keydown", listener);
    return () => view.removeEventListener("keydown", listener);
  }, [view]);

  const showDetailOnly = isNarrow && narrowPane === "detail" && selectedSkill !== null;
  const showCatalogOnly = isNarrow && !showDetailOnly;

  return (
    <SidebarInset
      aria-label={gt`Skills workspace`}
      data-skills-workspace=""
      className="h-dvh min-h-0 overflow-hidden"
    >
      <div
        ref={workspaceContainerRef}
        className="flex h-full min-h-0 min-w-0 flex-1 overflow-hidden"
      >
        <SkillsCatalogColumn
          environmentId={activeEnvironmentId}
          connectedEnvironments={connectedEnvironments}
          onSelectEnvironment={handleEnvironmentSelect}
          items={filteredItems}
          totalCatalogCount={catalog.items.length}
          selectedSkillId={selectedSkill?.id ?? null}
          onSelectSkill={(item) => selectSkill(item, undefined, { openDetailOnNarrow: true })}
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
          onRefresh={handleRefresh}
          onResetFilters={handleResetFilters}
          onNewSkill={() => handleNewSkill()}
          canCreateSkill={activeEnvironmentId !== null && activeProjects.length > 0}
          onBack={onBack}
          searchInputRef={searchInputRef}
          listScrollRef={listScrollRef}
          onSearchSubmit={handleSearchSubmit}
          onPaneActivate={() => {
            activePaneRef.current = "catalog";
          }}
          fullWidth={showCatalogOnly}
          hidden={showDetailOnly}
        />

        <SkillDetailPane
          environmentId={activeEnvironmentId}
          skill={selectedSkill}
          catalogItems={catalog.items}
          totalAutoDescBytes={catalog.summary.totalAutoDescBytes}
          catalogIsLoading={catalog.isLoading}
          catalogError={catalog.error}
          onRefreshCatalog={handleRefresh}
          projects={catalog.projects}
          initialFilePath={activeFilePath}
          mode={mode}
          onModeChange={handleModeChange}
          onSelectSkill={(item, initialFile) =>
            selectSkill(item, initialFile, { openDetailOnNarrow: true })
          }
          onActiveFileChange={handleActiveFileChange}
          onNewSkill={() => handleNewSkill()}
          canCreateSkill={activeEnvironmentId !== null && activeProjects.length > 0}
          onBack={
            showDetailOnly
              ? () => {
                  activePaneRef.current = "catalog";
                  setNarrowPane("catalog");
                }
              : undefined
          }
          readScrollRef={readScrollRef}
          refreshNonce={refreshNonce}
          onPaneActivate={() => {
            activePaneRef.current = "read";
          }}
          hidden={showCatalogOnly}
          io={io}
          canReadFiles={canReadFiles}
          onOpenNewThread={onOpenNewThread}
          onOpenScratchProject={onOpenScratchProject}
          onOpenInNvim={onOpenInNvim}
          remoteOpenState={remoteOpenStateOverride}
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
