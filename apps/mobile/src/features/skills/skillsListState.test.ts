import { ProjectId, ProviderInstanceId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";
import {
  NAVIGATION_TAB_ORDER,
  effectiveHiddenNavigationTabs,
  enabledNavigationTabs,
  moveNavigationTab,
  navigationCustomizationAvailable,
  toggleNavigationTabVisibility,
  visibleNavigationTabs,
} from "../layout/workspace/navigation-tab-order";
import {
  initialWorkspaceTabsState,
  workspaceTabOf,
  workspaceTabsReducer,
  workspaceUsesColumns,
} from "../layout/workspace/workspace-tabs-state";
import { buildNewSkillDraftPrompt, pickNewSkillProject } from "./skillAuthoring";
import {
  isSelectedSkillRow,
  selectedSkillKey,
  selectedSkillKeyOf,
  skillParamsKey,
} from "./skillParams";
import {
  buildSkillsCatalog,
  computeSkillByteSummary,
  discoverWorkspaceSkills,
} from "./skillsCatalog";
import {
  DEFAULT_SKILL_LIST_FILTER,
  filterSkillsCatalog,
  formatSkillBytes,
  formatSkillByteSummary,
  type SkillListFilter,
} from "./skillsListState";
import { skillOrigins, type SkillCatalogItem } from "./skillTypes";

const codex = ProviderInstanceId.make("codex");
const claude = ProviderInstanceId.make("claudeAgent");
const project = { id: ProjectId.make("project"), title: "Work", workspaceRoot: "/work" };
const agents = { id: ProjectId.make("agents"), title: "Personal", workspaceRoot: "/home/Agents" };
const items = skillOrigins.map((origin, index): SkillCatalogItem => ({
  id: origin,
  name: index === 0 ? "Recall" : "skill-" + index,
  origin,
  description: index === 1 ? "Read a note" : "",
  invoke: index === 2 ? "typed" : "auto",
  descBytes: 100 + index,
  providers: index === 0 ? [codex, claude] : [claude],
  enabled: index !== 5,
  workspace:
    index === 0
      ? {
          projectId: project.id,
          cwd: "/work",
          relativeDir: "skills/memory",
          skillMdPath: "skills/memory/SKILL.md",
        }
      : null,
  rawPath: index === 2 ? "/work/plugin" : "",
}));

function filtered(filter: Partial<SkillListFilter>) {
  return filterSkillsCatalog(items, { ...DEFAULT_SKILL_LIST_FILTER, ...filter }).map(
    (item) => item.origin,
  );
}

it("gives Skills its own customizable list and detail tab", () => {
  expect(NAVIGATION_TAB_ORDER).toEqual([
    "threads",
    "pullRequests",
    "issues",
    "skills",
    "projects",
    "usage",
  ]);
  expect(navigationCustomizationAvailable()).toBe(true);
  expect(workspaceUsesColumns("skills")).toBe(true);
  expect(workspaceTabOf("Skill")).toBe("skills");
  const order = moveNavigationTab(undefined, "skills", 0);
  const hidden = toggleNavigationTabVisibility(undefined, "skills");
  expect(enabledNavigationTabs(order, hidden)).not.toContain("skills");
  expect(enabledNavigationTabs(order, toggleNavigationTabVisibility(hidden, "skills"))[0]).toBe(
    "skills",
  );
  const aboveShared = moveNavigationTab(undefined, "skills", 2);
  expect(
    visibleNavigationTabs(
      aboveShared,
      effectiveHiddenNavigationTabs([], "threads", "pullRequests"),
    ),
  ).toEqual(["threads", "skills", "pullRequests", "projects"]);
  expect(
    visibleNavigationTabs(aboveShared, effectiveHiddenNavigationTabs([], "issues", "issues")),
  ).toEqual(["threads", "skills", "issues", "projects"]);
});

it("restores the Skills list position after cancelling its own search", () => {
  let state = initialWorkspaceTabsState("skills");
  state = workspaceTabsReducer(state, { type: "scroll", tab: "skills", offset: 350 });
  state = workspaceTabsReducer(state, { type: "search" });
  state = workspaceTabsReducer(state, { type: "query", query: "recall" });
  state = workspaceTabsReducer(state, { type: "select", tab: "issues" });
  expect(state.tabs.issues.query).toBe("");
  expect(state.tabs.skills.query).toBe("recall");
  state = workspaceTabsReducer(state, { type: "cancel", tab: "skills" });
  expect(state.tabs.skills).toMatchObject({ query: "", searchMode: "resting", scrollOffset: 350 });
});

it("searches names, descriptions, raw paths, relative directories and origins", () => {
  expect(filtered({ query: "  ReCALL " })).toEqual(["core"]);
  expect(filtered({ query: "A NOTE" })).toEqual(["openbot-managed"]);
  expect(filtered({ query: "work/plug" })).toEqual(["t3-pstack"]);
  expect(filtered({ query: "memory" })).toEqual(["core"]);
  expect(filtered({ query: "repo-LOCAL" })).toEqual(["repo-local"]);
});

it("combines origin, invocation and provider filters and groups both OpenBot sources", () => {
  expect(filtered({})).toEqual(skillOrigins);
  for (const origin of ["core", "t3-pstack", "repo-local", "external"] as const) {
    expect(filtered({ origin })).toEqual([origin]);
  }
  expect(filtered({ origin: "openbot" })).toEqual(["openbot-managed", "openbot-local"]);
  expect(filtered({ invoke: "typed" })).toEqual(["t3-pstack"]);
  expect(filtered({ invoke: "auto" })).not.toContain("t3-pstack");
  expect(filtered({ provider: codex })).toEqual(["core"]);
  expect(filtered({ provider: claude, invoke: "auto", origin: "openbot", query: "note" })).toEqual([
    "openbot-managed",
  ]);
  expect(filtered({ provider: codex, invoke: "typed" })).toEqual([]);
});

it("filters and sizes skills using the selected provider's own enabled, invoke, and description bytes", () => {
  const { items: built, summary } = buildSkillsCatalog({
    projects: [],
    providers: [
      {
        instanceId: codex,
        enabled: true,
        skills: [
          { name: "recall", path: "/skills/recall", enabled: true, description: "hey" },
          { name: "custom", path: "/skills/custom", enabled: true, description: "hey" },
          { name: "off", path: "/skills/off", enabled: true, description: "hey" },
        ],
      },
      {
        instanceId: claude,
        enabled: true,
        skills: [
          {
            name: "recall",
            path: "/skills/recall",
            enabled: true,
            userInvocationOnly: true,
            description: "hello",
          },
          { name: "custom", path: "/skills/custom", enabled: true, description: "hello" },
          { name: "off", path: "/skills/off", enabled: false, description: "hello" },
        ],
      },
    ],
  });
  expect(formatSkillByteSummary(summary, claude)).toMatchObject({
    autoSkillCount: 1,
    autoDescBytes: 5,
  });
  expect(
    filterSkillsCatalog(built, {
      ...DEFAULT_SKILL_LIST_FILTER,
      provider: claude,
      invoke: "auto",
    }).map((item) => [item.name, item.descBytes]),
  ).toEqual([["custom", 5]]);
  expect(
    filterSkillsCatalog(built, {
      ...DEFAULT_SKILL_LIST_FILTER,
      provider: claude,
      invoke: "typed",
    }).map((item) => [item.name, item.descBytes]),
  ).toEqual([["recall", 5]]);
});

it("surfaces discovery failures when every workspace listing rejects with a non-missing error", async () => {
  await expect(
    discoverWorkspaceSkills([agents], {
      listEntries: () => Promise.reject(new Error("Server offline")),
      readFile: () => Promise.reject(new Error("unused")),
    }),
  ).rejects.toThrow("Server offline");
  await expect(
    discoverWorkspaceSkills([agents], {
      listEntries: () => Promise.reject(new Error("ENOENT: no such file or directory")),
      readFile: () => Promise.reject(new Error("unused")),
    }),
  ).resolves.toEqual([]);
});

it("counts enabled automatic descriptions once across providers, or only for the chosen provider", () => {
  const summary = computeSkillByteSummary(items);
  expect(formatSkillByteSummary(summary, "all")).toMatchObject({
    autoSkillCount: 4,
    autoDescBytes: 408,
  });
  expect(formatSkillByteSummary(summary, codex)).toMatchObject({
    autoSkillCount: 1,
    autoDescBytes: 100,
  });
  expect(formatSkillByteSummary(summary, codex).label).toContain("100 B");
  expect([0, 312, 4300].map(formatSkillBytes)).toEqual(["0 B", "312 B", "4.2 KB"]);
});

it("targets the requested active project, then agents, then another active project", () => {
  const archived = { ...agents, archivedAt: "2026-01-01T00:00:00Z" };
  const scratch = { ...project, isScratch: true };
  expect(pickNewSkillProject([project, agents], project.id)).toBe(project);
  expect(pickNewSkillProject([project, agents])).toBe(agents);
  const titled = { ...agents, title: "AGENTS", workspaceRoot: "/work/tools" };
  expect(pickNewSkillProject([project, titled])).toBe(titled);
  expect(pickNewSkillProject([archived, project], archived.id)).toBe(project);
  expect(pickNewSkillProject([archived, scratch])).toBeNull();
  const prompt = buildNewSkillDraftPrompt({ project: agents });
  expect(prompt).toContain("writing-for-agents");
  expect(prompt).toContain("skills/manifest.toml");
  expect(prompt).toContain("goal, trigger, and consumers");
  expect(prompt).toMatch(/: $/);
  const local = buildNewSkillDraftPrompt({ project });
  expect(local).toContain("writing-for-agents");
  expect(local).not.toContain("skills/manifest.toml");
});

it("marks only the selected environment's skill while its detail is shown", () => {
  const params = { environmentId: "one", skillId: "core:recall" };
  const routes = [
    { key: "home", name: "Home" },
    { key: "detail", name: "Skill", params },
  ];
  const key = selectedSkillKey({ routes, index: 1 });
  expect(key).toBe(skillParamsKey(params));
  expect(isSelectedSkillRow(key, "one", "core:recall")).toBe(true);
  expect(isSelectedSkillRow(key, "two", "core:recall")).toBe(false);
  expect(selectedSkillKey({ routes, index: 0 })).toBeNull();
  expect(selectedSkillKeyOf({ skillId: "core:recall" })).toBeNull();
});
