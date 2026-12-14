import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { resolveSkillForProvider } from "@t3tools/client-runtime/skills/list-state";
import {
  buildNextSkillToolOverrides,
  extractInvokedThreadSkills,
  filterToolsForProvider,
  findThreadSkillTool,
  formatDrawerSectionQuote,
  formatWholeSkillReference,
  insertDrawerSnippetIntoDraft,
  mergeInvokedThreadSkills,
  mergePendingSkillOverrides,
  orderThreadDrawerSkills,
  providerEnforcesSkillOverrides,
  pruneConvergedSkillOverrides,
  resolveSkillForThreadWorkspace,
  resolveThreadSkillName,
  type InvokedThreadSkills,
  type PendingSkillOverride,
} from "@t3tools/client-runtime/skills/thread-drawer";
import {
  collectEffectiveSkillQueue,
  parseSkillMarkdownSections,
  SKILL_OVERVIEW_HEADING,
} from "@t3tools/client-runtime/skills/tweak";
import { skillReviewQueueAtom } from "@t3tools/client-runtime/skills/tweak-store";
import type {
  SkillCatalogItem,
  SkillCatalogProject,
  SkillCatalogProvider,
  SkillWorkspaceIo,
} from "@t3tools/client-runtime/skills/types";
import type { AtomCommandResult } from "@t3tools/client-runtime/state/runtime";
import type { ThreadStructureTurnItem } from "@t3tools/client-runtime/state/models";
import {
  AuthFilesystemReadScope,
  type AgentToolsSkill,
  type EnvironmentId,
  type ProjectId,
  type ProviderDriverKind,
  type ProviderInstanceId,
  type ScopedThreadRef,
  type ThreadId,
  type ThreadToolOverrides,
} from "@t3tools/contracts";
import { msg, T, useGT, useMessages } from "gt-react";
import {
  ArrowLeftIcon,
  FileDiffIcon,
  Maximize2Icon,
  MessageSquarePlusIcon,
  QuoteIcon,
  SearchIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";

import { useComposerDraftStore, type DraftId } from "~/composerDraftStore";
import { useComposerHandleContext } from "~/composerHandleContext";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { ScrollArea } from "~/components/ui/scroll-area";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Spinner } from "~/components/ui/spinner";
import { Switch } from "~/components/ui/switch";
import { toastManager } from "~/components/ui/toast";
import { m } from "~/i18n/messages";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { useRightPanelStore } from "~/rightPanelStore";
import { orchestrationEnvironment } from "~/state/orchestration";
import { formatEnvironmentQueryError, useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useEnvironmentScope } from "~/state/session";
import { threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import { SkillDiffDialog, type SkillDiffFileContentsLoader } from "./SkillDiffDialog";
import {
  openSkillInspectModal,
  resolveSkillQueueKey,
  type SkillInspectModalTarget,
} from "./skillInspectModalStore";
import { SkillBadges } from "./skillPresentation";
import { useWebSkillDocument } from "./useWebSkillDocument";
import { useWebSkillsCatalog } from "./useWebSkillsCatalog";

export interface ThreadSkillsPanelCatalogData {
  readonly items: readonly SkillCatalogItem[];
  readonly projects?: readonly SkillCatalogProject[] | undefined;
  readonly providers: readonly SkillCatalogProvider[];
  readonly isLoading: boolean;
  readonly error: string | null;
}

function ThreadSkillRow({
  item,
  providerId,
  tool,
  enforced,
  canToggle,
  checked,
  saving,
  onSelect,
  onExpand,
  onToggle,
}: {
  readonly item: SkillCatalogItem;
  readonly providerId: ProviderInstanceId | null;
  readonly tool: AgentToolsSkill | undefined;
  readonly enforced: boolean;
  readonly canToggle: boolean;
  readonly checked: boolean;
  readonly saving: boolean;
  readonly onSelect: () => void;
  readonly onExpand: () => void;
  readonly onToggle: (nextEnabled: boolean) => void;
}) {
  const gt = useGT();
  const displayItem = resolveSkillForProvider(item, providerId ?? "all");

  return (
    <div
      data-thread-skill-row={item.id}
      className="group/skill-row flex items-center gap-2 border-b border-border/60 px-3 py-2 transition-colors hover:bg-accent/40"
    >
      <button
        type="button"
        onClick={onSelect}
        className="flex min-w-0 flex-1 cursor-pointer flex-col gap-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span className="truncate text-sm font-medium text-foreground">{item.name}</span>
        <SkillBadges item={displayItem} />
        {item.description ? (
          <span className="line-clamp-1 text-xs text-muted-foreground">{item.description}</span>
        ) : null}
      </button>

      <div className="flex shrink-0 items-center gap-1.5">
        <SharedTooltipTrigger
          render={
            <Button
              type="button"
              size="icon-xs"
              variant="ghost-muted"
              data-thread-skill-expand={item.id}
              aria-label={gt`Expand ${{ name: item.name }}`}
              onClick={onExpand}
            >
              <Maximize2Icon />
            </Button>
          }
          label={gt`Open full view`}
          side="left"
        />

        {enforced && canToggle && tool ? (
          <Switch
            size="sm"
            aria-label={gt`Enable ${{ name: item.name }} for this thread`}
            checked={checked}
            disabled={saving}
            onCheckedChange={onToggle}
          />
        ) : null}
      </div>
    </div>
  );
}

function ThreadSkillDetailView({
  environmentId,
  skill,
  projects,
  providerSkillName,
  canReadFiles,
  io,
  loadDiffFileContents,
  onBack,
  onExpand,
  onInsert,
}: {
  readonly environmentId: EnvironmentId;
  readonly skill: SkillCatalogItem;
  readonly projects: readonly SkillCatalogProject[];
  readonly providerSkillName: string;
  readonly canReadFiles: boolean;
  readonly io?: SkillWorkspaceIo | null | undefined;
  readonly loadDiffFileContents?: SkillDiffFileContentsLoader | undefined;
  readonly onBack: () => void;
  readonly onExpand: () => void;
  readonly onInsert: (snippet: string) => void;
}) {
  const gt = useGT();
  const [diffOpen, setDiffOpen] = useState(false);
  const { state, refresh } = useWebSkillDocument({ environmentId, skill, io });
  const queueKey = resolveSkillQueueKey(environmentId, skill, projects);
  const queue = useAtomValue(skillReviewQueueAtom(queueKey));
  const workspace = skill.workspace;
  const loadedFrontmatter =
    state.status === "ready" || state.status === "loading" || state.status === "error"
      ? state.skillFrontmatter
      : undefined;
  const effectiveQueue = workspace
    ? collectEffectiveSkillQueue({
        queue,
        skillMdPath: workspace.skillMdPath,
        originalDescription: (loadedFrontmatter ?? skill).description,
        originalInvoke: (loadedFrontmatter ?? skill).invoke,
      })
    : [];

  return (
    <div data-thread-skill-detail={skill.id} className="flex h-full min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-1.5 border-b border-border px-3 py-2">
        <Button type="button" size="xs" variant="ghost" onClick={onBack}>
          <ArrowLeftIcon />
          {gt`Back`}
        </Button>
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
          {skill.name}
        </span>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div className="flex flex-col gap-3 p-3">
          <SkillBadges item={skill} />

          {skill.description ? (
            <p className="text-xs leading-relaxed text-muted-foreground">{skill.description}</p>
          ) : null}

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="xs"
              variant="default"
              onClick={() => onInsert(formatWholeSkillReference(skill, providerSkillName))}
            >
              <MessageSquarePlusIcon />
              {gt`Drop skill into composer`}
            </Button>

            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={!workspace || !canReadFiles}
              onClick={() => setDiffOpen(true)}
            >
              <FileDiffIcon />
              {gt`Diff`}
            </Button>

            <Button type="button" size="xs" variant="outline" onClick={onExpand}>
              <Maximize2Icon />
              {gt`Expand`}
            </Button>
          </div>

          {state.status === "loading" ? (
            <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
              <Spinner className="size-3.5" />
              <span>{gt`Loading skill…`}</span>
            </div>
          ) : null}

          {state.status === "metadata-only" ? (
            <p className="text-xs text-muted-foreground">
              <T>Only metadata is available. This skill is outside your project workspaces.</T>
            </p>
          ) : null}

          {state.status === "error" ? (
            <div className="flex flex-col items-start gap-2 rounded-md border border-border p-3">
              <p className="text-xs text-destructive-foreground">{state.message}</p>
              <Button type="button" size="xs" variant="outline" onClick={refresh}>
                {gt`Retry`}
              </Button>
            </div>
          ) : null}

          {state.status === "ready" ? (
            <div className="flex flex-col gap-2">
              {state.truncated ? (
                <p className="text-xs text-muted-foreground">
                  <T>Preview truncated</T>
                </p>
              ) : null}
              <p className="text-xs font-medium text-muted-foreground">
                <T>Quote section into composer</T>
              </p>
              {parseSkillMarkdownSections(state.body).map((section) => {
                const headingLabel =
                  section.id === "overview" && section.heading === SKILL_OVERVIEW_HEADING
                    ? gt`Overview`
                    : section.heading;
                return (
                  <button
                    key={section.id}
                    type="button"
                    data-thread-skill-section={section.id}
                    onClick={() =>
                      onInsert(
                        formatDrawerSectionQuote({
                          skill,
                          filePath: state.activeFilePath,
                          heading: section.heading,
                          body: section.body,
                        }),
                      )
                    }
                    className="flex w-full cursor-pointer flex-col gap-1 rounded-lg border border-border/80 bg-muted/25 p-2.5 text-left transition-colors hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    <span className="flex items-center justify-between gap-2 text-xs font-medium text-foreground">
                      <span className="truncate">{headingLabel}</span>
                      <QuoteIcon aria-hidden className="size-3 shrink-0 text-muted-foreground" />
                    </span>
                    <span className="line-clamp-3 text-xs leading-relaxed text-muted-foreground">
                      {section.body}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      </ScrollArea>

      {diffOpen && workspace && canReadFiles ? (
        <SkillDiffDialog
          open={diffOpen}
          onOpenChange={setDiffOpen}
          environmentId={environmentId}
          skillName={skill.name}
          workspace={workspace}
          draftNotes={effectiveQueue}
          loadDiffFileContents={loadDiffFileContents}
        />
      ) : null}
    </div>
  );
}

export function ThreadSkillsPanel({
  environmentId,
  threadRef,
  isServerThread = true,
  projectId,
  threadCwd,
  providerId,
  driverKind,
  toolOverrides,
  turnItems = [],
  composerDraftTarget,
  canOperate,
  canReadFiles: canReadFilesOverride,
  onFocusComposer,
  catalog: catalogOverride,
  io,
  loadDiffFileContents,
  loadThreadTranscript: loadThreadTranscriptOverride,
  saveToolOverrides: saveToolOverridesOverride,
  onOpenSkillModal,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadRef: ScopedThreadRef;
  readonly isServerThread?: boolean;
  readonly projectId: ProjectId | null;
  readonly threadCwd: string | null;
  readonly providerId: ProviderInstanceId | null;
  readonly driverKind: ProviderDriverKind | null | undefined;
  readonly toolOverrides: ThreadToolOverrides | undefined;
  readonly turnItems?: readonly ThreadStructureTurnItem[];
  readonly composerDraftTarget: ScopedThreadRef | DraftId;
  readonly canOperate: boolean;
  readonly canReadFiles?: boolean | undefined;
  readonly onFocusComposer?: (() => void) | undefined;
  readonly catalog?: ThreadSkillsPanelCatalogData | undefined;
  readonly io?: SkillWorkspaceIo | null | undefined;
  readonly loadDiffFileContents?: SkillDiffFileContentsLoader | undefined;
  readonly loadThreadTranscript?:
    | ((
        target: {
          readonly environmentId: EnvironmentId;
          readonly input: { readonly threadId: ThreadId };
        },
        options: { readonly signal: AbortSignal },
      ) => Promise<
        AtomCommandResult<
          { readonly items: ReadonlyArray<{ readonly item: ThreadStructureTurnItem }> },
          unknown
        >
      >)
    | undefined;
  readonly saveToolOverrides?:
    | ((target: {
        readonly environmentId: EnvironmentId;
        readonly input: {
          readonly threadId: ThreadId;
          readonly toolOverrides: ThreadToolOverrides;
        };
      }) => Promise<AtomCommandResult<unknown, unknown>>)
    | undefined;
  readonly onOpenSkillModal?: ((target: SkillInspectModalTarget) => void) | undefined;
}) {
  const gt = useGT();
  const messages = useMessages();
  const view = useOwnerWindow();
  const composerRef = useComposerHandleContext();
  const scopeCanReadFiles = useEnvironmentScope(environmentId, AuthFilesystemReadScope);
  const canReadFiles = canReadFilesOverride ?? scopeCanReadFiles;

  const loadedCatalog = useWebSkillsCatalog(catalogOverride ? null : environmentId);
  const catalog = catalogOverride ?? loadedCatalog;

  const tools = useEnvironmentQuery(
    serverEnvironment.toolsList({
      environmentId,
      input: {
        ...(projectId ? { projectId } : {}),
        ...(isServerThread ? { threadId: threadRef.threadId } : {}),
      },
    }),
    messages,
  );
  const defaultSave = useAtomCommand(threadEnvironment.setToolOverrides, { reportFailure: false });
  const defaultLoadTranscript = useAtomCommand(orchestrationEnvironment.threadTranscript, {
    reportFailure: false,
  });
  const save = saveToolOverridesOverride ?? defaultSave;
  const loadTranscript = loadThreadTranscriptOverride ?? defaultLoadTranscript;

  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState("");
  const [selection, setSelection] = useState<SkillCatalogItem | null>(null);
  const [transcriptRetryNonce, setTranscriptRetryNonce] = useState(0);
  const [transcriptInvoked, setTranscriptInvoked] = useState<{
    readonly key: string;
    readonly retryNonce: number;
    readonly status: "ready" | "error";
    readonly invoked: InvokedThreadSkills | null;
  } | null>(null);

  const transcriptKey = scopedThreadKey(threadRef);
  const fetchTranscript = useEffectEvent((signal: AbortSignal) =>
    loadTranscript({ environmentId, input: { threadId: threadRef.threadId } }, { signal }),
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Fetch the full thread transcript once while the Skills panel is open so deferred earlier tool calls are scanned for invoked skills.
  useEffect(() => {
    if (!isServerThread) return;
    const controller = new AbortController();
    void fetchTranscript(controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result._tag === "Success") {
        setTranscriptInvoked({
          key: transcriptKey,
          retryNonce: transcriptRetryNonce,
          status: "ready",
          invoked: extractInvokedThreadSkills(result.value.items.map((entry) => entry.item)),
        });
      } else {
        setTranscriptInvoked({
          key: transcriptKey,
          retryNonce: transcriptRetryNonce,
          status: "error",
          invoked: null,
        });
      }
    });
    return () => controller.abort();
  }, [isServerThread, transcriptKey, transcriptRetryNonce]);

  const currentTranscript =
    transcriptInvoked?.key === transcriptKey &&
    transcriptInvoked.retryNonce === transcriptRetryNonce
      ? transcriptInvoked
      : null;
  const loadingTranscript = isServerThread && currentTranscript === null;
  const transcriptFailed = isServerThread && currentTranscript?.status === "error";

  const [overrideSync, setOverrideSync] = useState<{
    readonly server: ThreadToolOverrides | undefined;
    readonly pending: Readonly<Record<string, PendingSkillOverride>>;
  }>({ server: toolOverrides, pending: {} });
  const pendingOverrides =
    overrideSync.server === toolOverrides
      ? overrideSync.pending
      : pruneConvergedSkillOverrides(toolOverrides, overrideSync.pending);
  if (overrideSync.server !== toolOverrides) {
    setOverrideSync({ server: toolOverrides, pending: pendingOverrides });
  }
  const effectiveToolOverrides = mergePendingSkillOverrides(toolOverrides, pendingOverrides);
  const enforced = providerEnforcesSkillOverrides(driverKind);
  const providerTools = filterToolsForProvider(tools.data?.skills, providerId);

  const resolveForWorkspace = (item: SkillCatalogItem) => {
    const catalogSkill = catalog.items.find((entry) => entry.id === item.id) ?? item;
    if (projectId === null) return catalogSkill;
    return resolveSkillForThreadWorkspace({
      skill: catalogSkill,
      providers: catalog.providers,
      providerId,
      projectId,
      threadCwd,
    });
  };

  const openModal = (item: SkillCatalogItem) => {
    const resolved = resolveForWorkspace(item);
    const open = onOpenSkillModal ?? openSkillInspectModal;
    open({
      threadRef,
      skillId: resolved.id,
      skillName: resolved.name,
      skillPath: resolved.rawPath,
      skillDescription: resolved.description,
      initialSkill: resolved,
    });
  };

  const insertIntoComposer = (snippet: string) => {
    const store = useComposerDraftStore.getState();
    const existing = store.getComposerDraft(composerDraftTarget)?.prompt ?? "";
    const nextPrompt = insertDrawerSnippetIntoDraft(existing, snippet);
    store.setPrompt(composerDraftTarget, nextPrompt);
    useRightPanelStore.getState().setMaximized(threadRef, false);
    view.requestAnimationFrame(() => {
      if (onFocusComposer) {
        onFocusComposer();
      } else {
        composerRef?.current?.focusAtEnd();
      }
    });
  };

  const toggle = async (tool: AgentToolsSkill, nextEnabled: boolean) => {
    if (saving || !enforced || !canOperate || !isServerThread) return;
    const nextOverrides = buildNextSkillToolOverrides({
      current: effectiveToolOverrides,
      skillName: tool.name,
      nextEnabled,
      settingsEnabled: tool.settingsEnabled,
    });
    setSaving(true);
    const result = await save({
      environmentId,
      input: {
        threadId: threadRef.threadId,
        toolOverrides: nextOverrides,
      },
    });
    setSaving(false);
    if (result._tag === "Failure") {
      toastManager.add({
        type: "error",
        title: m(msg("Could not save settings")),
        description: formatEnvironmentQueryError(result.cause, messages),
      });
      return;
    }
    const key = tool.name.toLowerCase();
    const pendingValue = nextEnabled === tool.settingsEnabled ? null : nextEnabled;
    setOverrideSync((current) => ({
      server: current.server,
      pending: pruneConvergedSkillOverrides(current.server, {
        ...current.pending,
        [key]: { skillName: tool.name, value: pendingValue },
      }),
    }));
  };

  if (selection) {
    const skill = resolveForWorkspace(selection);
    const detailTool = findThreadSkillTool(skill, providerId, providerTools);
    const providerSkillName = resolveThreadSkillName(skill, providerId, detailTool);
    return (
      <ThreadSkillDetailView
        environmentId={environmentId}
        skill={skill}
        projects={catalog.projects ?? []}
        providerSkillName={providerSkillName}
        canReadFiles={canReadFiles}
        io={io}
        loadDiffFileContents={loadDiffFileContents}
        onBack={() => setSelection(null)}
        onExpand={() => openModal(skill)}
        onInsert={insertIntoComposer}
      />
    );
  }

  const enabled = new Map(
    Object.entries(effectiveToolOverrides?.skills ?? {}).map(([name, value]) => [
      name.toLowerCase(),
      value,
    ]),
  );
  const disabledSkillNames = new Set<string>();
  for (const [name, value] of enabled.entries()) {
    if (value === false) disabledSkillNames.add(name);
  }
  for (const tool of providerTools) {
    const key = tool.name.toLowerCase();
    if ((enabled.get(key) ?? tool.settingsEnabled) === false) disabledSkillNames.add(key);
  }

  const liveInvokedSkills = extractInvokedThreadSkills(turnItems);
  const invokedSkills = mergeInvokedThreadSkills(
    currentTranscript?.invoked ?? null,
    liveInvokedSkills,
  );
  const { active, other } = orderThreadDrawerSkills({
    items: catalog.items,
    providerId,
    projectId,
    threadCwd,
    toolSkillNames: new Set(providerTools.map((tool) => tool.name.toLowerCase())),
    disabledSkillNames,
    invokedSkills,
    query,
  });

  const canToggle = canOperate && isServerThread;

  return (
    <section
      aria-label={gt`Thread skills`}
      data-thread-skills-panel=""
      className="flex h-full min-h-0 flex-1 flex-col bg-background"
    >
      <div className="flex shrink-0 flex-col gap-2 border-b border-border px-3 py-2.5">
        <div className="relative flex items-center">
          <SearchIcon
            aria-hidden
            className="pointer-events-none absolute left-2.5 z-10 size-3.5 text-muted-foreground"
          />
          <div className="min-w-0 flex-1 [&_input]:pl-8 [&_input]:pr-7">
            <Input
              size="compact"
              type="search"
              aria-label={gt`Search skills`}
              placeholder={gt`Search skills`}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          {query ? (
            <div className="absolute right-1 z-10">
              <Button
                type="button"
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`Clear search`}
                onClick={() => setQuery("")}
              >
                <XIcon />
              </Button>
            </div>
          ) : null}
        </div>
        {!enforced && driverKind ? (
          <p className="text-xs text-muted-foreground">
            <T>This provider can’t mute skills for individual threads.</T>
          </p>
        ) : null}
      </div>

      <ScrollArea className="min-h-0 flex-1">
        {catalog.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
            <Spinner className="size-3.5" />
            <span>{gt`Loading skills…`}</span>
          </div>
        ) : active.length === 0 && other.length === 0 ? (
          <p className="p-6 text-center text-xs text-muted-foreground">
            {catalog.error ?? (query.trim() ? gt`No matching skills` : gt`No skills yet`)}
          </p>
        ) : (
          <div className="flex flex-col pb-4">
            {active.length > 0 ? (
              <div data-thread-skills-section="invoked">
                <h3 className="px-3 pt-3 pb-1 text-xs font-medium text-muted-foreground">
                  <T>Invoked in this thread</T>
                </h3>
                {active.map((item) => {
                  const tool = findThreadSkillTool(item, providerId, providerTools);
                  return (
                    <ThreadSkillRow
                      key={item.id}
                      item={item}
                      providerId={providerId}
                      tool={tool}
                      enforced={enforced}
                      canToggle={canToggle}
                      checked={
                        tool ? (enabled.get(tool.name.toLowerCase()) ?? tool.settingsEnabled) : true
                      }
                      saving={saving}
                      onSelect={() => setSelection(item)}
                      onExpand={() => openModal(item)}
                      onToggle={(nextEnabled) => {
                        if (tool) void toggle(tool, nextEnabled);
                      }}
                    />
                  );
                })}
                {transcriptFailed ? (
                  <div className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs text-muted-foreground">
                    <span>
                      <T>Could not scan earlier thread history.</T>
                    </span>
                    <Button
                      type="button"
                      size="micro"
                      variant="outline"
                      onClick={() => setTranscriptRetryNonce((value) => value + 1)}
                    >
                      {gt`Retry`}
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : !query.trim() ? (
              <div data-thread-skills-section="invoked" className="px-3 pt-3 pb-1">
                <h3 className="text-xs font-medium text-muted-foreground">
                  <T>Invoked in this thread</T>
                </h3>
                {loadingTranscript ? (
                  <div className="flex items-center gap-1.5 pt-1.5 text-xs text-muted-foreground">
                    <Spinner className="size-3" />
                    <span>{gt`Scanning thread transcript…`}</span>
                  </div>
                ) : transcriptFailed ? (
                  <div className="flex items-center justify-between gap-2 pt-1 text-xs text-muted-foreground">
                    <span>
                      <T>Could not scan earlier thread history.</T>
                    </span>
                    <Button
                      type="button"
                      size="micro"
                      variant="outline"
                      onClick={() => setTranscriptRetryNonce((value) => value + 1)}
                    >
                      {gt`Retry`}
                    </Button>
                  </div>
                ) : (
                  <p className="pt-1 text-xs text-muted-foreground">
                    <T>No skills invoked in this thread yet.</T>
                  </p>
                )}
              </div>
            ) : null}

            {other.length > 0 ? (
              <div data-thread-skills-section="all">
                <h3 className="px-3 pt-4 pb-1 text-xs font-medium text-muted-foreground">
                  <T>All skills</T>
                </h3>
                {other.map((item) => {
                  const tool = findThreadSkillTool(item, providerId, providerTools);
                  return (
                    <ThreadSkillRow
                      key={item.id}
                      item={item}
                      providerId={providerId}
                      tool={tool}
                      enforced={enforced}
                      canToggle={canToggle}
                      checked={
                        tool ? (enabled.get(tool.name.toLowerCase()) ?? tool.settingsEnabled) : true
                      }
                      saving={saving}
                      onSelect={() => setSelection(item)}
                      onExpand={() => openModal(item)}
                      onToggle={(nextEnabled) => {
                        if (tool) void toggle(tool, nextEnabled);
                      }}
                    />
                  );
                })}
              </div>
            ) : null}
          </div>
        )}
      </ScrollArea>
    </section>
  );
}
