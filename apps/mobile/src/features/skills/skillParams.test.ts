import { isSelectedSkillRow, skillParamsKey } from "@t3tools/client-runtime/skills/params";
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
import { selectedSkillKey, selectedSkillKeyOf } from "./skillParams";

it("gives Skills its own customizable list and detail tab", () => {
  expect(NAVIGATION_TAB_ORDER).toEqual(["threads", "pullRequests", "issues", "skills", "usage"]);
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
  ).toEqual(["threads", "skills", "pullRequests", "usage"]);
  expect(
    visibleNavigationTabs(aboveShared, effectiveHiddenNavigationTabs([], "issues", "issues")),
  ).toEqual(["threads", "skills", "issues", "usage"]);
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
