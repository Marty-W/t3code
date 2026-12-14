import { RegistryContext } from "@effect/atom-react";
import { dedupeIssueCitationThreads } from "@t3tools/client-runtime/issue-citation";
import {
  EnvironmentId,
  IssueTrackerKind,
  ProjectId,
  ThreadId,
  type IssueDetail,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import { useState } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import type { ChatComposerHandle } from "~/components/chat/ChatComposer";
import { PortalContainerContext } from "~/components/ui/portal-container";
import { toastManager } from "~/components/ui/toast";
import { useComposerDraftStore } from "~/composerDraftStore";
import { ComposerHandleContext } from "~/composerHandleContext";
import { issueEnvironment } from "~/state/issues";

import { act, render } from "../../../test/render";
import { IssueDetailPanel } from "./IssueDetailPanel";
import { IssueSelectionToolbar } from "./IssueSelectionToolbar";

const ENV_ID = EnvironmentId.make("env-1");
const PROJECT_ID = ProjectId.make("project-1");
const ACTIVE_THREAD_ID = ThreadId.make("thread-active");
const LINKED_THREAD_ID = ThreadId.make("thread-linked");

const reference = {
  projectId: PROJECT_ID,
  tracker: IssueTrackerKind.make("github"),
  host: "github.com",
  scope: "owner/repo",
  key: "42",
};

function makeDetail(canComment: boolean): IssueDetail {
  return {
    tracker: reference.tracker,
    host: "github.com",
    scope: "owner/repo",
    key: "42",
    displayKey: "VIB-42",
    title: "Port passage citations",
    url: "https://github.com/owner/repo/issues/42",
    author: { id: "u-author", login: "martin", name: "Martin", avatarUrl: null },
    state: { category: "open", name: "Open" },
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    closedAt: null,
    assignees: [],
    labels: [],
    commentCount: 2,
    projectId: PROJECT_ID,
    projectTitle: "Project",
    writable: canComment,
    capabilities: {
      create: false,
      edit: true,
      comment: true,
      labels: false,
      assignees: false,
      reactions: false,
      templates: false,
      linkedPullRequests: false,
      events: false,
      search: false,
    },
    viewerPermissions: {
      setState: false,
      comment: canComment,
      edit: true,
      labels: false,
      assignees: false,
    },
    states: [],
    viewer: null,
    body: "Keep description verbatim across surfaces.",
    comments: [
      {
        id: "c-1",
        author: { id: "u-alice", login: "alice", name: "Alice", avatarUrl: null },
        body: "Ship on thebox after checking pop-out windows.",
        createdAt: "2026-01-02T00:00:00.000Z",
        updatedAt: "2026-01-02T00:00:00.000Z",
        url: "https://github.com/owner/repo/issues/42#issuecomment-1",
      },
      {
        id: "c-2",
        author: null,
        body: "Anonymous remark without author login.",
        createdAt: "2026-01-03T00:00:00.000Z",
        updatedAt: "2026-01-03T00:00:00.000Z",
        url: null,
      },
    ],
    commentsCursor: null,
    events: [],
    linkedPullRequests: [],
  } as unknown as IssueDetail;
}

function setup(canComment = true) {
  const detail = makeDetail(canComment);
  useComposerDraftStore.setState({
    draftsByThreadKey: {},
    draftThreadsByThreadKey: {},
    logicalProjectDraftThreadKeyByLogicalProjectKey: {},
  });
  const detailAtom = issueEnvironment.detail({ environmentId: ENV_ID, input: reference });
  return AtomRegistry.make({
    initialValues: [
      Atom.initialValue(detailAtom, AsyncResult.success(detail)),
      Atom.initialValue(issueEnvironment.comment.permissionAtom(ENV_ID), true),
    ],
  });
}

function makeSizedContainer() {
  const container = document.createElement("div");
  container.style.width = "720px";
  container.style.height = "640px";
  return container;
}

async function selectSubstring(container: HTMLElement, text: string) {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  let targetNode: Text | null = null;
  let startOffset = -1;
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const idx = node.textContent?.indexOf(text) ?? -1;
    if (idx >= 0) {
      targetNode = node as Text;
      startOffset = idx;
      break;
    }
  }
  if (!targetNode || startOffset < 0) {
    throw new Error(`Could not find text node containing "${text}"`);
  }
  const targetEl = targetNode.parentElement!;
  const range = document.createRange();
  range.setStart(targetNode, startOffset);
  range.setEnd(targetNode, startOffset + text.length);
  const selection = window.getSelection()!;
  await act(() => {
    targetEl.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, button: 0, isPrimary: true }),
    );
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
    window.dispatchEvent(
      new PointerEvent("pointerup", { bubbles: true, button: 0, isPrimary: true }),
    );
    window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, button: 0, detail: 1 }));
  });
}

function LinkedThreadToolbarHarness({
  portalHost,
  onQuoteInThread,
}: {
  readonly portalHost: HTMLElement;
  readonly onQuoteInThread: (
    thread: { readonly id: string; readonly title: string; readonly isSource: boolean },
    markdown: string,
  ) => void;
}) {
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null);
  const threads = dedupeIssueCitationThreads({ id: ACTIVE_THREAD_ID, title: "Current work" }, [
    { id: LINKED_THREAD_ID, title: "Follow-up thread" },
    { id: ACTIVE_THREAD_ID, title: "Current work" },
  ]);
  return (
    <PortalContainerContext value={portalHost}>
      <div ref={setViewport} className="h-64 w-96 overflow-y-auto p-4">
        <div data-issue-citation-source="comment" data-issue-citation-author="alice">
          <p>Ship on thebox after checking pop-out windows.</p>
        </div>
        <div data-issue-citation-source="comment">
          <p>Anonymous remark without author login.</p>
        </div>
      </div>
      <IssueSelectionToolbar
        viewport={viewport}
        displayKey="VIB-42"
        resetKey="issue-42"
        canComment={false}
        threads={threads}
        onQuoteInComment={() => undefined}
        onQuoteInThread={onQuoteInThread}
        onQuoteInNewThread={() => undefined}
      />
    </PortalContainerContext>
  );
}

describe("IssueDetailPanel passage citations", () => {
  it("cites a description passage into the issue comment composer with an optional note while keeping native selection intact", async () => {
    const registry = setup(true);
    await using screen = await render(
      <RegistryContext value={registry}>
        <IssueDetailPanel environmentId={ENV_ID} reference={reference} />
      </RegistryContext>,
      { container: makeSizedContainer() },
    );

    await expect.element(screen.getByText(/Keep description verbatim/)).toBeVisible();
    await selectSubstring(screen.container, "Keep description verbatim");

    const citeButton = page.getByRole("button", { name: "Cite selected passage" });
    await expect.element(citeButton).toBeVisible();
    expect(window.getSelection()?.toString()).toBe("Keep description verbatim");

    await citeButton.click();

    const dialog = page.getByRole("dialog", { name: "Cite passage" });
    await expect.element(dialog).toBeVisible();
    await expect.element(dialog.getByText("VIB-42 · Description")).toBeVisible();

    const noteField = dialog.getByRole("textbox", { name: "Add an optional note" });
    await userEvent.fill(noteField, "Please verify this edge case");
    await dialog.getByRole("button", { name: /Issue comment/ }).click();

    await expect.element(dialog).not.toBeInTheDocument();
    const commentBox = screen.getByRole("textbox", { name: "Add a comment" });
    await expect
      .element(commentBox)
      .toHaveValue("> Keep description verbatim\n\nPlease verify this edge case");
    await expect.element(commentBox).toHaveFocus();

    await selectSubstring(screen.container, "Ship on thebox");
    await page.getByRole("button", { name: "Cite selected passage" }).click();
    await page.getByRole("button", { name: /Issue comment/ }).click();
    await expect
      .element(commentBox)
      .toHaveValue(
        "> Keep description verbatim\n\nPlease verify this edge case\n\n> Ship on thebox\n\n",
      );
  });

  it("attributes comment authors and merges citations into the active thread composer while focusing it", async () => {
    const registry = setup(true);
    const activeThreadRef: ScopedThreadRef = {
      environmentId: ENV_ID,
      threadId: ACTIVE_THREAD_ID,
    };
    const focusAtEnd = vi.fn();

    await using screen = await render(
      <RegistryContext value={registry}>
        <ComposerHandleContext value={{ current: { focusAtEnd } as unknown as ChatComposerHandle }}>
          <IssueDetailPanel
            environmentId={ENV_ID}
            reference={reference}
            threadRef={activeThreadRef}
          />
        </ComposerHandleContext>
      </RegistryContext>,
      { container: makeSizedContainer() },
    );

    await expect.element(screen.getByText(/Ship on thebox/)).toBeVisible();
    await selectSubstring(screen.container, "Ship on thebox");
    await page.getByRole("button", { name: "Cite selected passage" }).click();

    const dialog = page.getByRole("dialog", { name: "Cite passage" });
    await expect.element(dialog.getByText("VIB-42 · alice")).toBeVisible();
    await userEvent.fill(
      dialog.getByRole("textbox", { name: "Add an optional note" }),
      "Check deployment",
    );
    await dialog.getByRole("button", { name: /Current thread/ }).click();

    await expect.element(dialog).not.toBeInTheDocument();
    expect(useComposerDraftStore.getState().getComposerDraft(activeThreadRef)?.prompt).toBe(
      "In `VIB-42` (comment by alice):\n> Ship on thebox\n\nCheck deployment",
    );
    await vi.waitFor(() => expect(focusAtEnd).toHaveBeenCalledOnce());

    await selectSubstring(screen.container, "Anonymous remark");
    await page.getByRole("button", { name: "Cite selected passage" }).click();
    await expect.element(dialog.getByText("VIB-42 · Comment")).toBeVisible();
    await dialog.getByRole("button", { name: /Current thread/ }).click();

    expect(useComposerDraftStore.getState().getComposerDraft(activeThreadRef)?.prompt).toBe(
      "In `VIB-42` (comment by alice):\n> Ship on thebox\n\nCheck deployment\n\nIn `VIB-42` (comment):\n> Anonymous remark\n\n",
    );
  });

  it("hides issue comment when read-only, copies to clipboard with a toast, and opens a new draft thread with the formatted quote", async () => {
    const registry = setup(false);
    await using screen = await render(
      <RegistryContext value={registry}>
        <IssueDetailPanel environmentId={ENV_ID} reference={reference} />
      </RegistryContext>,
      { container: makeSizedContainer() },
    );
    using writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    using addToast = vi.spyOn(toastManager, "add");
    using navigateSpy = vi
      .spyOn(screen.router!, "navigate")
      .mockImplementation(async () => undefined);

    await expect.element(screen.getByText(/Keep description verbatim/)).toBeVisible();
    await selectSubstring(screen.container, "Keep description verbatim");
    await page.getByRole("button", { name: "Cite selected passage" }).click();

    const dialog = page.getByRole("dialog", { name: "Cite passage" });
    await expect.element(dialog).toBeVisible();
    await expect
      .element(dialog.getByRole("button", { name: /Issue comment/ }))
      .not.toBeInTheDocument();

    await dialog.getByRole("button", { name: /Copy quote/ }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    await vi.waitFor(() =>
      expect(writeText).toHaveBeenCalledWith("> Keep description verbatim\n\n"),
    );
    await vi.waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({ type: "success", title: "Quote copied" }),
      ),
    );

    await selectSubstring(screen.container, "Ship on thebox");
    await page.getByRole("button", { name: "Cite selected passage" }).click();
    await userEvent.fill(
      dialog.getByRole("textbox", { name: "Add an optional note" }),
      "Start fresh",
    );
    await dialog.getByRole("button", { name: /New thread/ }).click();

    await vi.waitFor(() => expect(navigateSpy).toHaveBeenCalledOnce());
    const navCall = navigateSpy.mock.calls[0]?.[0] as {
      to?: string;
      params?: { draftId?: string };
    };
    expect(navCall.to).toBe("/draft/$draftId");
    const draftId = navCall.params?.draftId;
    expect(draftId).toBeTruthy();
    const draftThread = useComposerDraftStore.getState().draftThreadsByThreadKey[draftId!];
    expect(draftThread?.environmentId).toBe(ENV_ID);
    expect(draftThread?.projectId).toBe(PROJECT_ID);
    await vi.waitFor(() =>
      expect(useComposerDraftStore.getState().draftsByThreadKey[draftId!]?.prompt).toBe(
        "In `VIB-42` (comment by alice):\n> Ship on thebox\n\nStart fresh",
      ),
    );
  });

  it("renders into the portal container for pop-out windows and deduplicates active and linked thread destinations", async () => {
    const portalHost = document.createElement("div");
    document.body.append(portalHost);
    using _cleanup = {
      [Symbol.dispose]: () => portalHost.remove(),
    };
    const onQuoteInThread = vi.fn();

    await using screen = await render(
      <LinkedThreadToolbarHarness portalHost={portalHost} onQuoteInThread={onQuoteInThread} />,
      { container: makeSizedContainer() },
    );

    await selectSubstring(screen.container, "Ship on thebox");
    const citeButton = page.getByRole("button", { name: "Cite selected passage" });
    await expect.element(citeButton).toBeVisible();
    expect(portalHost.contains(citeButton.element())).toBe(true);

    await citeButton.click();
    const dialog = page.getByRole("dialog", { name: "Cite passage" });
    await expect.element(dialog).toBeVisible();
    expect(portalHost.contains(dialog.element())).toBe(true);
    expect(dialog.getByRole("button", { name: /Current work/ }).elements()).toHaveLength(1);
    await expect.element(dialog.getByRole("button", { name: /Follow-up thread/ })).toBeVisible();

    await dialog.getByRole("button", { name: /Follow-up thread/ }).click();
    expect(onQuoteInThread).toHaveBeenCalledWith(
      { id: LINKED_THREAD_ID, title: "Follow-up thread", isSource: false },
      "In `VIB-42` (comment by alice):\n> Ship on thebox\n\n",
    );
  });
});
