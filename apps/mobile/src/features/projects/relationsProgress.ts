import type { IssueComment } from "@t3tools/contracts";

export type RelationChildStatusBucket = "done" | "active" | "todo" | "canceled" | "other";

export interface RelationChildRow {
  readonly key: string;
  readonly status: string | null;
  readonly title: string;
  readonly url: string | null;
  readonly bucket: RelationChildStatusBucket;
}

export interface RelationsChildProgress {
  readonly done: number;
  readonly active: number;
  readonly todo: number;
  readonly canceled: number;
  readonly total: number;
  readonly children: ReadonlyArray<RelationChildRow>;
}

function childBucket(status: string | null): RelationChildStatusBucket {
  switch (status?.toLowerCase()) {
    case "done":
      return "done";
    case "in progress":
      return "active";
    case "triage":
    case "backlog":
    case "todo":
      return "todo";
    case "canceled":
    case "cancelled":
      return "canceled";
    default:
      return "other";
  }
}

function parseChild(line: string): RelationChildRow | null {
  const match =
    /^(?:\[([a-z][a-z0-9]*-\d+)\]\(([^\s)]+)\)|([a-z][a-z0-9]*-\d+))(?:\s+\[([^\]]+)\])?(?:\s+(.+))?$/i.exec(
      line,
    );
  if (!match) return null;
  const [, linkKey, url, plainKey, state, title = ""] = match;
  const key = linkKey ?? plainKey;
  if (!key || (!state && title.startsWith("["))) return null;
  const status = state?.trim() || null;
  return { key: key.toUpperCase(), status, title, url: url ?? null, bucket: childBucket(status) };
}

export function parseRelationsCommentBody(body: string): RelationsChildProgress | null {
  const children: RelationChildRow[] = [];
  const seen = new Set<string>();
  const counts = { done: 0, active: 0, todo: 0, canceled: 0 };
  let inChildren = false;
  for (const raw of body.split("\n")) {
    const line = raw.trim();
    let row: string;
    if (!inChildren) {
      const header = /^\*\*Children:\*\*(?:\s+(.*))?$/i.exec(line);
      if (!header) continue;
      inChildren = true;
      if (!header[1]) continue;
      row = header[1];
    } else {
      if (!line) continue;
      if (/^\*\*[^*]+:\*\*/.test(line)) break;
      if (!line.startsWith("- ")) return null;
      row = line.slice(2).trim();
    }
    const child = parseChild(row);
    if (!child) return null;
    if (seen.has(child.key)) continue;
    seen.add(child.key);
    children.push(child);
    if (child.bucket !== "other") counts[child.bucket]++;
  }
  return children.length ? { ...counts, total: children.length, children } : null;
}

export function parseRelationsChildProgress(
  comments: ReadonlyArray<Pick<IssueComment, "id" | "author" | "body">>,
): RelationsChildProgress | null {
  for (const { id, author, body } of comments) {
    if (
      !id.endsWith("-relations") &&
      !(author?.isBot && author.name?.toLowerCase() === "vib relations")
    ) {
      continue;
    }
    const progress = parseRelationsCommentBody(body);
    if (progress) return progress;
  }
  return null;
}
