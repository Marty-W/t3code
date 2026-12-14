import { useAtomValue } from "@effect/atom-react";
import {
  type SkillInvokeFilter,
  type SkillOriginFilter,
  type SkillProviderFilter,
} from "@t3tools/client-runtime/skills/list-state";
import { skillParamsKey } from "@t3tools/client-runtime/skills/params";
import { collectEffectiveSkillQueue } from "@t3tools/client-runtime/skills/tweak";
import { skillReviewQueueAtom } from "@t3tools/client-runtime/skills/tweak-store";
import type { SkillCatalogItem } from "@t3tools/client-runtime/skills/types";
import type { EnvironmentId, ProviderInstanceId } from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import {
  ArrowLeftIcon,
  ChevronDownIcon,
  PlusIcon,
  RotateCcwIcon,
  SearchIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useRef, type RefObject } from "react";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "~/components/ui/menu";
import { RefreshIcon } from "~/components/ui/refresh-icon";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { cn } from "~/lib/utils";
import { SKILL_ORIGIN_FILTERS, SKILL_ORIGIN_LABELS, SkillBadges } from "./skillPresentation";

export interface SkillEnvironmentOption {
  readonly environmentId: EnvironmentId;
  readonly label: string;
}

export interface SkillProviderOption {
  readonly providerId: ProviderInstanceId;
  readonly label: string;
}

function SkillRowQueueBadge({
  queueKey,
  item,
}: {
  readonly queueKey: string;
  readonly item: SkillCatalogItem;
}) {
  const gt = useGT();
  const queue = useAtomValue(skillReviewQueueAtom(queueKey));
  const count = item.workspace
    ? collectEffectiveSkillQueue({
        queue,
        skillMdPath: item.workspace.skillMdPath,
        originalDescription: item.description,
        originalInvoke: item.invoke,
      }).length
    : queue.notes.length;
  if (count === 0) return null;
  return (
    <Badge variant="info" size="sm" data-skill-queue-badge="" aria-label={gt`${{ count }} queued`}>
      {count}
    </Badge>
  );
}

export function SkillsCatalogColumn({
  environmentId,
  connectedEnvironments,
  onSelectEnvironment,
  items,
  totalCatalogCount,
  selectedSkillId,
  onSelectSkill,
  query,
  onQueryChange,
  origin,
  onOriginChange,
  invoke,
  onInvokeChange,
  provider,
  onProviderChange,
  providers,
  providerLabelById,
  byteSummaryLabel,
  isLoading,
  isRefreshing,
  error,
  onRefresh,
  onResetFilters,
  onNewSkill,
  canCreateSkill,
  onBack,
  searchInputRef,
  listScrollRef,
  onSearchSubmit,
  onPaneActivate,
  fullWidth = false,
  hidden = false,
}: {
  readonly environmentId: EnvironmentId | null;
  readonly connectedEnvironments: readonly SkillEnvironmentOption[];
  readonly onSelectEnvironment: (environmentId: EnvironmentId) => void;
  readonly items: readonly SkillCatalogItem[];
  readonly totalCatalogCount: number;
  readonly selectedSkillId: string | null;
  readonly onSelectSkill: (item: SkillCatalogItem) => void;
  readonly query: string;
  readonly onQueryChange: (query: string) => void;
  readonly origin: SkillOriginFilter;
  readonly onOriginChange: (origin: SkillOriginFilter) => void;
  readonly invoke: SkillInvokeFilter;
  readonly onInvokeChange: (invoke: SkillInvokeFilter) => void;
  readonly provider: SkillProviderFilter;
  readonly onProviderChange: (provider: SkillProviderFilter) => void;
  readonly providers: readonly SkillProviderOption[];
  readonly providerLabelById: ReadonlyMap<ProviderInstanceId, string>;
  readonly byteSummaryLabel: string;
  readonly isLoading: boolean;
  readonly isRefreshing: boolean;
  readonly error: string | null;
  readonly onRefresh: () => void;
  readonly onResetFilters: () => void;
  readonly onNewSkill: () => void;
  readonly canCreateSkill: boolean;
  readonly onBack: () => void;
  readonly searchInputRef: RefObject<HTMLInputElement | null>;
  readonly listScrollRef?: RefObject<HTMLDivElement | null>;
  readonly onSearchSubmit?: () => void;
  readonly onPaneActivate?: () => void;
  readonly fullWidth?: boolean;
  readonly hidden?: boolean;
}) {
  const gt = useGT();
  const messages = useMessages();
  const listContainerRef = useRef<HTMLDivElement | null>(null);
  const customized =
    query.trim().length > 0 || origin !== "all" || invoke !== "all" || provider !== "all";
  const activeEnvironment =
    connectedEnvironments.find((entry) => entry.environmentId === environmentId) ?? null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Keeps the keyboard-selected skill row scrolled into view.
  useEffect(() => {
    if (!selectedSkillId || !listContainerRef.current) return;
    const rows = listContainerRef.current.querySelectorAll<HTMLElement>("[data-skill-row-id]");
    for (const row of rows) {
      if (row.dataset.skillRowId === selectedSkillId) {
        row.scrollIntoView({ block: "nearest" });
        break;
      }
    }
  }, [selectedSkillId]);

  const activeProviderLabel =
    provider === "all" ? gt`All providers` : (providerLabelById.get(provider) ?? String(provider));

  return (
    <aside
      aria-label={gt`Skills catalog`}
      data-skills-catalog=""
      onPointerDownCapture={onPaneActivate}
      onFocusCapture={onPaneActivate}
      className={cn(
        "h-full min-h-0 shrink-0 flex-col bg-sidebar/40",
        hidden ? "hidden" : "flex",
        fullWidth ? "w-full" : "w-72 border-r border-border lg:w-80 xl:w-96",
      )}
    >
      <div className="flex h-[var(--workspace-topbar-height)] shrink-0 items-center gap-2 border-b border-border px-3">
        <SharedTooltipTrigger
          render={
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={gt`Back to threads`}
              onClick={onBack}
            >
              <ArrowLeftIcon />
            </Button>
          }
          label={gt`Back (Esc)`}
          side="bottom"
        />
        <h1 className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
          <T>Skills</T>
        </h1>
        {connectedEnvironments.length > 1 && activeEnvironment ? (
          <Menu>
            <MenuTrigger
              render={
                <Button type="button" size="xs" variant="outline" aria-label={gt`Environment`} />
              }
            >
              <span className="max-w-28 truncate">{activeEnvironment.label}</span>
              <ChevronDownIcon />
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuRadioGroup
                value={activeEnvironment.environmentId}
                onValueChange={(value) => {
                  if (typeof value === "string") {
                    const match = connectedEnvironments.find(
                      (entry) => entry.environmentId === value,
                    );
                    if (match) onSelectEnvironment(match.environmentId);
                  }
                }}
              >
                {connectedEnvironments.map((entry) => (
                  <MenuRadioItem key={entry.environmentId} value={entry.environmentId} closeOnClick>
                    {entry.label}
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
            </MenuPopup>
          </Menu>
        ) : null}
        <SharedTooltipTrigger
          render={
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={gt`Refresh skills`}
              disabled={environmentId === null || isRefreshing}
              onClick={onRefresh}
            >
              <RefreshIcon refreshing={isRefreshing} />
            </Button>
          }
          label={gt`Refresh skills`}
          side="bottom"
        />
        <SharedTooltipTrigger
          render={
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={gt`New skill`}
              disabled={!canCreateSkill}
              onClick={onNewSkill}
            >
              <PlusIcon />
            </Button>
          }
          label={gt`New skill`}
          side="bottom"
        />
      </div>

      <div className="flex shrink-0 flex-col gap-2.5 border-b border-border px-3 py-2.5">
        <div className="relative flex items-center">
          <SearchIcon
            aria-hidden
            className="pointer-events-none absolute left-2.5 z-10 size-3.5 text-muted-foreground"
          />
          <div className="min-w-0 flex-1 [&_input]:pl-8 [&_input]:pr-7">
            <Input
              ref={searchInputRef}
              size="compact"
              type="search"
              value={query}
              aria-label={gt`Search skills`}
              placeholder={gt`Search skills… (/)`}
              onChange={(event) => onQueryChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  if (query.length > 0) {
                    onQueryChange("");
                  }
                  event.currentTarget.blur();
                  return;
                }
                if (event.key === "Enter") {
                  event.preventDefault();
                  event.stopPropagation();
                  event.currentTarget.blur();
                  onSearchSubmit?.();
                }
              }}
            />
          </div>
          {query.length > 0 ? (
            <div className="absolute right-1 z-10">
              <Button
                type="button"
                size="icon-micro"
                variant="ghost-muted"
                aria-label={gt`Clear search`}
                onClick={() => {
                  onQueryChange("");
                  searchInputRef.current?.focus();
                }}
              >
                <XIcon />
              </Button>
            </div>
          ) : null}
        </div>

        <div
          role="group"
          aria-label={gt`Filter by origin`}
          className="flex flex-wrap items-center gap-1"
        >
          {SKILL_ORIGIN_FILTERS.map((value) => {
            const labelEntry = SKILL_ORIGIN_LABELS[value];
            const label = typeof labelEntry === "string" ? labelEntry : messages(labelEntry);
            const active = origin === value;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={active}
                data-skill-origin-filter={value}
                onClick={() => onOriginChange(value)}
                className={cn(
                  "cursor-pointer rounded-md border px-2 py-0.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  active
                    ? "border-primary/40 bg-primary/12 text-foreground"
                    : "border-border bg-background/60 text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                {label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <ToggleGroup
            variant="segmented"
            aria-label={gt`Filter by invocation`}
            value={[invoke]}
            onValueChange={(values) => {
              const next = values[0];
              if (next === "all" || next === "auto" || next === "typed") {
                onInvokeChange(next);
              }
            }}
          >
            <Toggle value="all" data-skill-invoke-filter="all">
              {gt({ context: "skill filter" })`All`}
            </Toggle>
            <Toggle value="auto" data-skill-invoke-filter="auto">
              {gt({ context: "skill invocation filter" })`Auto`}
            </Toggle>
            <Toggle value="typed" data-skill-invoke-filter="typed">
              {gt({ context: "skill invocation filter" })`Typed`}
            </Toggle>
          </ToggleGroup>

          <Menu>
            <MenuTrigger
              render={
                <Button
                  type="button"
                  size="xs"
                  variant={provider === "all" ? "outline" : "secondary"}
                  aria-label={gt`Filter by provider`}
                  data-skill-provider-filter=""
                />
              }
            >
              <span className="max-w-28 truncate">{activeProviderLabel}</span>
              <ChevronDownIcon />
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuRadioGroup
                value={provider}
                onValueChange={(value) => {
                  if (typeof value === "string") {
                    onProviderChange(value as SkillProviderFilter);
                  }
                }}
              >
                <MenuRadioItem value="all" closeOnClick>
                  {gt`All providers`}
                </MenuRadioItem>
                {providers.map((entry) => (
                  <MenuRadioItem key={entry.providerId} value={entry.providerId} closeOnClick>
                    {entry.label}
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
            </MenuPopup>
          </Menu>
        </div>

        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="min-w-0 truncate tabular-nums" data-skill-byte-summary="">
            {byteSummaryLabel}
          </span>
          {customized ? (
            <Button type="button" size="micro" variant="ghost-muted" onClick={onResetFilters}>
              <RotateCcwIcon />
              {gt`Reset`}
            </Button>
          ) : null}
        </div>
        {error && items.length > 0 ? (
          <p className="text-xs text-destructive-foreground">{error}</p>
        ) : null}
      </div>

      <div
        ref={(node) => {
          listContainerRef.current = node;
          if (listScrollRef) listScrollRef.current = node;
        }}
        role="listbox"
        aria-label={gt`Skill list`}
        className="min-h-0 flex-1 overflow-y-auto p-1.5"
      >
        {environmentId === null ? (
          <div className="flex flex-col items-center gap-1 px-4 py-10 text-center">
            <p className="text-sm font-medium text-foreground">
              <T>Connect an environment</T>
            </p>
            <p className="text-xs text-muted-foreground">
              <T>Connect an environment to browse its skills.</T>
            </p>
          </div>
        ) : isLoading && items.length === 0 ? (
          <div className="flex flex-col gap-2 p-2">
            <div className="h-16 animate-pulse rounded-lg bg-muted/50" />
            <div className="h-16 animate-pulse rounded-lg bg-muted/40" />
            <div className="h-16 animate-pulse rounded-lg bg-muted/30" />
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
            <p className="text-sm font-medium text-foreground">
              {totalCatalogCount > 0
                ? gt`No matching skills`
                : error
                  ? gt`Could not load skills`
                  : gt`No skills yet`}
            </p>
            <p className="text-xs text-muted-foreground">
              {totalCatalogCount > 0
                ? gt`Try a different search or filter.`
                : (error ??
                  (canCreateSkill
                    ? gt`Create a skill in one of your projects.`
                    : gt`Add a project to create a skill.`))}
            </p>
            {totalCatalogCount > 0 && customized ? (
              <Button type="button" size="xs" variant="outline" onClick={onResetFilters}>
                {gt`Reset filters`}
              </Button>
            ) : error ? (
              <Button type="button" size="xs" variant="outline" onClick={onRefresh}>
                {gt`Retry`}
              </Button>
            ) : canCreateSkill ? (
              <Button type="button" size="xs" variant="outline" onClick={onNewSkill}>
                <PlusIcon />
                {gt`New skill`}
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col gap-0.5">
            {items.map((item) => {
              const selected = item.id === selectedSkillId;
              const providerHint = item.providers
                .map((id) => providerLabelById.get(id) ?? id)
                .join(", ");
              const queueKey = skillParamsKey({ environmentId, skillId: item.id });
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  data-skill-row-id={item.id}
                  onClick={() => onSelectSkill(item)}
                  className={cn(
                    "flex w-full cursor-pointer flex-col gap-1.5 rounded-lg border px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    selected
                      ? "border-border bg-accent text-accent-foreground"
                      : "border-transparent hover:bg-accent/50",
                  )}
                >
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                      {item.name}
                    </span>
                    <SkillRowQueueBadge queueKey={queueKey} item={item} />
                    {providerHint ? (
                      <span className="max-w-[40%] shrink-0 truncate text-2xs text-muted-foreground">
                        {providerHint}
                      </span>
                    ) : null}
                  </div>
                  <SkillBadges item={item} />
                  <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                    {item.description || gt`No description`}
                  </p>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
