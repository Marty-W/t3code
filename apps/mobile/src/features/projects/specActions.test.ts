import { expect, it } from "vite-plus/test";

import { makeIssue, makeProject } from "./projectTestFixtures";
import { collectSpecEntries } from "./specCatalogState";
import { isSelectedSpecRow, selectedSpecKey, selectedSpecKeyOf, specParams } from "./specParams";
import { specStateTargets } from "./specStateTargets";

it("keeps the writable tracker binding separate from the owning project and highlights only its scoped row", () => {
  const api = makeProject("API", { archivedAt: "2026-01-03" });
  const main = makeProject("Main", { trackedFolders: [{ name: "API", path: api.workspaceRoot }] });
  const issue = makeIssue("API-7");
  const [spec] = collectSpecEntries([issue], [main, api]);
  const params = specParams(spec!);
  expect(params).toMatchObject({ projectId: api.id, ownerProjectId: main.id, issueKey: "API-7" });
  const selected = selectedSpecKey({
    index: 0,
    routes: [{ key: "current", name: "Spec", params }],
  });
  expect(isSelectedSpecRow(selected, issue)).toBe(true);
  expect(isSelectedSpecRow(selected, { ...issue, scope: "ALL" })).toBe(false);
  expect(isSelectedSpecRow(selected, { ...issue, host: "other.host" })).toBe(false);
  expect(selectedSpecKeyOf({ ...params, tracker: "github" })).not.toBe(selected);
  expect(selectedSpecKeyOf({ ...params, ownerProjectId: null })).toBe(selected);
  expect(selectedSpecKeyOf({ projectId: api.id })).toBeNull();
});

it("uses the tracker's exact names for reversible transitions without reopening completed specs", () => {
  const todo = { category: "open", name: "TODO" } as const;
  const parked = { category: "open", name: "Parked" } as const;
  const canceled = { category: "closed", name: "cANCELED" } as const;
  const states = [todo, parked, canceled];
  expect(specStateTargets("API", todo, states)).toStrictEqual({
    park: "Parked",
    drop: "cANCELED",
    restore: undefined,
    unpark: undefined,
  });
  expect(specStateTargets("API", parked, states)).toMatchObject({
    unpark: "TODO",
    drop: "cANCELED",
  });
  expect(specStateTargets("API", canceled, states)).toStrictEqual({
    restore: "TODO",
    park: undefined,
    unpark: undefined,
    drop: undefined,
  });
  expect(
    specStateTargets("API", { category: "closed", name: "Done" }, states).restore,
  ).toBeUndefined();
  expect(specStateTargets("API", todo, [todo, canceled]).park).toBeUndefined();
});

it("never offers writes through the ALL scope or without permitted workflow states", () => {
  const states = [
    { category: "open", name: "Todo" },
    { category: "open", name: "Parked" },
    { category: "closed", name: "Canceled" },
  ] as const;
  for (const current of states) {
    expect(Object.values(specStateTargets("all", current, states)).filter(Boolean)).toEqual([]);
    expect(Object.values(specStateTargets("API", current, [])).filter(Boolean)).toEqual([]);
  }
});
