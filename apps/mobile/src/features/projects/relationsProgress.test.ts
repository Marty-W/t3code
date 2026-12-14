import { describe, expect, it } from "vite-plus/test";

import { parseRelationsChildProgress, parseRelationsCommentBody } from "./relationsProgress";

const author = { isBot: true, login: "vib", name: "vib relations", avatarUrl: null };
const url = "https://linear.app/vib/issue/VIB-2108";
const single = `**Children:** [VIB-2108](${url}) [Todo] Title`;

describe("Relations progress", () => {
  it("uses the shim comment rather than copied text in another comment", () => {
    const copied = { id: "1", author: null, body: single.replace("Todo", "Done") };
    const relations = { id: "VIB-2107-relations", author, body: single };
    expect(parseRelationsChildProgress([copied])).toBeNull();
    expect(parseRelationsChildProgress([copied, relations])).toEqual({
      done: 0,
      active: 0,
      todo: 1,
      canceled: 0,
      total: 1,
      children: [{ key: "VIB-2108", status: "Todo", title: "Title", url, bucket: "todo" }],
    });
  });

  it("counts unique children only and keeps missing targets without inventing their state", () => {
    const body = [
      "**Parent:** [VIB-123](url) [Done] Parent",
      "",
      "**Children:**",
      `- [VIB-2108](${url}) [Done] Title`,
      "- [VIB-2109](https://linear.app/vib/issue/VIB-2109) [In Progress] Title 2",
      "- vib-2108 [Done] Duplicate",
      "- VIB-2110 [Canceled] Dropped",
      "- VIB-2111 [Todo] Plan",
      "- [VIB-2112](url)",
      "- VIB-2113 Missing status",
      "",
      "**Blocked by:**",
      "- VIB-999 [Done] Blocker",
    ].join("\r\n");
    const result = parseRelationsCommentBody(body);
    expect(result).toMatchObject({ done: 1, active: 1, todo: 1, canceled: 1, total: 6 });
    expect(result?.children[1]).toMatchObject({
      key: "VIB-2109",
      status: "In Progress",
      title: "Title 2",
      bucket: "active",
    });
    expect(result?.children.slice(-2)).toEqual([
      { key: "VIB-2112", url: "url", title: "", status: null, bucket: "other" },
      { key: "VIB-2113", url: null, title: "Missing status", status: null, bucket: "other" },
    ]);
  });

  it("does not display progress for an empty, missing or broken section", () => {
    expect(parseRelationsChildProgress([])).toBeNull();
    expect(parseRelationsCommentBody("**Blocks:** VIB-20")).toBeNull();
    expect(parseRelationsCommentBody("**Children:**\n\n**Related:** VIB-20")).toBeNull();
    expect(
      parseRelationsCommentBody(
        "**Children:**\n- [VIB-1](url) [Done] One\n\n- [VIB-2](url) [Todo] Two",
      ),
    ).toMatchObject({ done: 1, todo: 1, total: 2 });
    expect(
      parseRelationsCommentBody("**Children:**\n- [VIB-1](url) [Done] One\n\n- [VIB-2](broken"),
    ).toBeNull();
    expect(
      parseRelationsCommentBody("**Children:**\n- [VIB-1](url) [Done] One\n- [VIB-2](broken"),
    ).toBeNull();
  });
});
