import { describe, expect, it } from "vite-plus/test";
import {
  effectiveHiddenNavigationTabs,
  moveNavigationTab,
  toggleNavigationTabVisibility,
  visibleNavigationTabs,
  resolveNavigationTabOrder,
} from "./navigation-tab-order";

describe("navigation tab order", () => {
  it("keeps the other shared entry available when its remembered holder is hidden", () => {
    const hidden = effectiveHiddenNavigationTabs(
      ["usage", "pullRequests"],
      "threads",
      "pullRequests",
    );
    expect(visibleNavigationTabs(undefined, hidden)).toEqual([
      "threads",
      "issues",
      "skills",
      "projects",
    ]);
    const activeHidden = effectiveHiddenNavigationTabs(["issues"], "issues", "issues");
    expect(visibleNavigationTabs(undefined, activeHidden)).toEqual([
      "threads",
      "pullRequests",
      "skills",
      "projects",
    ]);
    expect(
      visibleNavigationTabs(
        undefined,
        effectiveHiddenNavigationTabs(["issues", "pullRequests"], "threads", "issues"),
      ),
    ).toEqual(["threads", "skills", "projects", "usage"]);
    expect(
      visibleNavigationTabs(undefined, effectiveHiddenNavigationTabs([], "threads", "issues")),
    ).toEqual(["threads", "issues", "skills", "projects"]);
  });

  it("adds Projects without overwriting an older order and lets users move, hide and restore it", () => {
    const order = resolveNavigationTabOrder([
      "usage",
      "threads",
      "pullRequests",
      "issues",
      "skills",
    ]);
    expect(order).toEqual(["usage", "threads", "pullRequests", "issues", "skills", "projects"]);
    const moved = moveNavigationTab(order, "projects", 0);
    const hidden = toggleNavigationTabVisibility(["usage"], "projects");
    expect(visibleNavigationTabs(moved, hidden)).not.toContain("projects");
    expect(visibleNavigationTabs(moved, toggleNavigationTabVisibility(hidden, "projects"))[0]).toBe(
      "projects",
    );
  });
});
