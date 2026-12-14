import { expect, it } from "vite-plus/test";

import { buildProjectBriefingPrompt, buildSpecResumeDraft } from "./projectBriefingPrompt";

it("requests a read-only briefing across the cluster and distinguishes zero from unknown counts", () => {
  const project = {
    title: "Console",
    workspaceRoot: "/src/web",
    trackedFolders: [
      { name: "API", path: "/src/backend" },
      { name: "Docs", path: "/notes" },
    ],
  };
  const prompt = buildProjectBriefingPrompt({ project, openSpecCount: 0, triageCount: 4 });
  for (const term of [
    "Console",
    "/src/web",
    "API: /src/backend",
    "Docs: /notes",
    "branch",
    "dirty working tree",
    "recent commits",
    "Open specs (0)",
    "triage issues (4)",
    "setup-project",
    "AGENTS.md",
    "verify skill",
    "issue tracker binding",
    "Wait for follow-up",
  ]) {
    expect(prompt).toContain(term);
  }
  const unknown = buildProjectBriefingPrompt({
    project: { title: "App", workspaceRoot: "/src/app" },
  });
  expect(unknown).not.toContain("Tracked sibling folders:");
  expect(unknown).toContain("Open specs and triage issues");
});

it("identifies the spec in a resume draft", () => {
  expect(buildSpecResumeDraft({ key: "VIB-7", title: "New project" })).toBe(
    "Resume work on VIB-7: New project",
  );
});
