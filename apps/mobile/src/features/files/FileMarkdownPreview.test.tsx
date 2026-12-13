/* oxlint-disable t3code/no-mock-soup-in-tests -- pre-existing React Native jsdom test predating no-mock-soup-in-tests */
import type { ReactElement, ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";

import { LARGE_MARKDOWN_CHUNK_MAX_CHARS } from "@t3tools/shared/markdownChunks";
import { nativeSourceRowId } from "./nativeSourceFileAdapter";
import type { SelectableMarkdownTextProps } from "../../native/SelectableMarkdownText.types";
import {
  clearReviewCommentTarget,
  getReviewCommentSelection,
} from "../review/reviewCommentSelection";

const harness = vi.hoisted(() => ({
  navigate: vi.fn(),
  dispatch: vi.fn(),
  alert: vi.fn(),
  markdownCalls: [] as Array<SelectableMarkdownTextProps>,
  sourceSurfaceProps: null as {
    readonly selectedRowIds?: ReadonlyArray<string>;
    readonly onPressLine?: (input: {
      readonly rowId: string;
      readonly gesture: "tap" | "longPress";
    }) => void;
  } | null,
  selectionBarAction: null as {
    readonly title: string;
    readonly onOpenComment: (() => void) | null;
  } | null,
  sheetProps: null as { readonly title: string; readonly onClose: () => void } | null,
  actionRows: [] as Array<{
    readonly label: string;
    readonly description?: string;
    readonly onPress: () => void;
  }>,
}));

vi.mock("@react-navigation/native", () => ({
  StackActions: { push: (name: string, params: unknown) => ({ type: "PUSH", name, params }) },
  useNavigation: () => ({
    navigate: harness.navigate,
    dispatch: harness.dispatch,
  }),
}));

vi.mock("react-native", () => ({
  Platform: { OS: "android" },
  ScrollView: ({ children }: { readonly children?: ReactNode }) => <div>{children}</div>,
  View: ({ children }: { readonly children?: ReactNode }) => <div>{children}</div>,
}));

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 16, left: 0 }),
}));
vi.mock("../review/ReviewSelectionActionBar", () => ({
  ReviewSelectionActionBar: (props: {
    readonly action: { readonly title: string; readonly onOpenComment: (() => void) | null } | null;
  }) => {
    harness.selectionBarAction = props.action;
    return null;
  },
}));
vi.mock("@legendapp/list/react-native", () => ({
  LegendList: (props: {
    readonly data: ReadonlyArray<{ readonly text: string; readonly lines: number }>;
    readonly keyExtractor: (
      item: { readonly text: string; readonly lines: number },
      index: number,
    ) => string;
    readonly renderItem: (info: {
      item: { readonly text: string; readonly lines: number };
      index: number;
    }) => ReactElement;
  }) => (
    <div>
      {props.data.map((item, index) => (
        <div key={props.keyExtractor(item, index)}>{props.renderItem({ item, index })}</div>
      ))}
    </div>
  ),
}));

vi.mock("../../native/NativeScrollViewMarker", () => ({
  NativeScrollView: ({ children }: { readonly children?: ReactNode }) => <div>{children}</div>,
}));
vi.mock("../../components/ui/RefreshControl", () => ({ RefreshControl: () => null }));
vi.mock("../../components/ui/AppText", () => ({
  AppText: ({ children }: { readonly children?: ReactNode }) => <span>{children}</span>,
}));
vi.mock("../../components/ui/Dialog", () => ({
  alert: (...args: unknown[]) => harness.alert(...args),
}));
vi.mock("../../components/ui/Sheet", () => ({
  Sheet: (props: {
    readonly title: string;
    readonly onClose: () => void;
    readonly children?: ReactNode;
  }) => {
    harness.sheetProps = { title: props.title, onClose: props.onClose };
    return (
      <div data-testid="sheet" data-title={props.title}>
        {props.children}
      </div>
    );
  },
}));
vi.mock("../../components/ui/ListSection", () => ({
  ListSection: (props: { readonly title?: string; readonly children?: ReactNode }) => (
    <div data-section-title={props.title}>{props.children}</div>
  ),
}));
vi.mock("../../components/ui/ListActionRow", () => ({
  ListActionRow: (props: {
    readonly label: string;
    readonly description?: string;
    readonly onPress: () => void;
  }) => {
    harness.actionRows.push({
      label: props.label,
      description: props.description,
      onPress: props.onPress,
    });
    return (
      <button type="button" onClick={props.onPress}>
        {props.label}
      </button>
    );
  },
}));
vi.mock("../../components/ui/FilePreviewModal", () => ({ FilePreviewModal: () => null }));
vi.mock("../../components/ui/VideoPreviewModal", () => ({ VideoPreviewModal: () => null }));
vi.mock("../../native/useMarkdownImageSource", () => ({
  useMarkdownImageSource: () => () => null,
}));
vi.mock("../settings/appearance/AppearancePreferencesProvider", () => ({
  useAppearancePreferences: () => ({
    appearance: { baseFontSize: 15 },
    fontFamilies: { regular: "System", bold: "System-Bold" },
    monoFontFamily: "monospace",
  }),
}));
vi.mock("../../lib/useUniwindTheme", () => ({
  useUniwindTheme: () => ({
    "--color-md-body": "#111111",
    "--color-md-strong": "#000000",
    "--color-md-link": "#2255cc",
    "--color-md-blockquote-border": "#888888",
    "--color-md-code-bg": "#f0f0f0",
    "--color-md-code-text": "#333333",
    "--color-md-hr": "#cccccc",
  }),
}));
vi.mock("../../native/SelectableMarkdownText", () => ({
  SelectableMarkdownText: (props: SelectableMarkdownTextProps) => {
    harness.markdownCalls.push(props);
    return <div data-testid="selectable-markdown" />;
  },
}));
vi.mock("./SourceFileSurface", () => ({
  SourceFileSurface: (props: {
    readonly selectedRowIds?: ReadonlyArray<string>;
    readonly onPressLine?: (input: {
      readonly rowId: string;
      readonly gesture: "tap" | "longPress";
    }) => void;
  }) => {
    harness.sourceSurfaceProps = props;
    return <div data-testid="source-file-surface" />;
  },
}));
vi.mock("../threads/ThreadMarkdownImage", () => ({
  ThreadMarkdownImage: () => null,
  ThreadMarkdownImageView: () => null,
  ThreadMarkdownImageUnavailable: () => null,
}));
vi.mock("../threads/ThreadMarkdownVideo", () => ({
  ThreadMarkdownVideo: () => null,
}));

import { FileMarkdownPreview } from "./FileMarkdownPreview";

const ENVIRONMENT_ID = EnvironmentId.make("env-1");
const THREAD_ID = ThreadId.make("thread-1");

function renderPreview(props: Parameters<typeof FileMarkdownPreview>[0]) {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  act(() => {
    root.render(<FileMarkdownPreview {...props} />);
  });
  return {
    container,
    rerender(nextProps: Parameters<typeof FileMarkdownPreview>[0]) {
      harness.markdownCalls.length = 0;
      harness.sheetProps = null;
      harness.actionRows.length = 0;
      act(() => {
        root.render(<FileMarkdownPreview {...nextProps} />);
      });
    },
    [Symbol.dispose]: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

beforeEach(() => {
  clearReviewCommentTarget();
  harness.navigate.mockReset();
  harness.dispatch.mockReset();
  harness.alert.mockReset();
  harness.markdownCalls.length = 0;
  harness.sheetProps = null;
  harness.actionRows.length = 0;
});

describe("FileMarkdownPreview", () => {
  it("passes Annotate label and callback when threadId is present and omits both when threadId is null", () => {
    using preview = renderPreview({
      cwd: "/repo",
      environmentId: ENVIRONMENT_ID,
      markdown: "# Title\n\nHello world",
      relativePath: "docs/README.md",
      threadId: THREAD_ID,
    });

    expect(harness.markdownCalls).toHaveLength(1);
    expect(harness.markdownCalls[0]?.citeLabel).toBe("Annotate");
    expect(typeof harness.markdownCalls[0]?.onCiteText).toBe("function");

    preview.rerender({
      cwd: "/repo",
      environmentId: ENVIRONMENT_ID,
      markdown: "# Title\n\nHello world",
      relativePath: "docs/README.md",
      threadId: null,
    });

    expect(harness.markdownCalls).toHaveLength(1);
    expect(harness.markdownCalls[0]?.citeLabel).toBeUndefined();
    expect(harness.markdownCalls[0]?.onCiteText).toBeUndefined();
  });

  it("sets a file review comment target and navigates to ThreadReviewComment on a single match", () => {
    const markdown = [
      "---",
      "title: Guide",
      "---",
      "",
      "# Heading",
      "",
      "Annotate **this passage** cleanly.",
    ].join("\n");

    using _preview = renderPreview({
      cwd: "/repo",
      environmentId: ENVIRONMENT_ID,
      markdown,
      relativePath: "docs/guide.md",
      threadId: THREAD_ID,
    });

    act(() => {
      harness.markdownCalls[0]?.onCiteText?.("Annotate this passage cleanly.");
    });

    const selection = getReviewCommentSelection();
    expect(selection.target?.source).toBe("file");
    expect(selection.target?.filePath).toBe("docs/guide.md");
    expect(selection.target?.startIndex).toBe(6);
    expect(selection.target?.endIndex).toBe(6);
    expect(selection.target?.lines[6]?.content).toBe("Annotate **this passage** cleanly.");
    expect(harness.navigate).toHaveBeenCalledWith("ThreadReviewComment", {
      environmentId: ENVIRONMENT_ID,
      threadId: THREAD_ID,
    });
    expect(harness.sheetProps).toBeNull();
  });

  it("opens the Choose passage sheet on duplicate matches and opens ThreadReviewComment when one is picked", () => {
    const markdown = [
      "First shared phrase here.",
      "Middle separator line.",
      "Second shared phrase here.",
    ].join("\n");

    using preview = renderPreview({
      cwd: "/repo",
      environmentId: ENVIRONMENT_ID,
      markdown,
      relativePath: "docs/notes.md",
      threadId: THREAD_ID,
    });

    act(() => {
      harness.markdownCalls[0]?.onCiteText?.("shared phrase");
    });

    expect(harness.navigate).not.toHaveBeenCalled();
    expect(harness.sheetProps?.title).toBe("Choose passage");
    expect(
      harness.actionRows.map((row) => ({ label: row.label, description: row.description })),
    ).toEqual([
      { label: "Line 1", description: "First shared phrase here." },
      { label: "Line 3", description: "Second shared phrase here." },
    ]);

    const secondChoice = harness.actionRows[1]!;
    harness.actionRows.length = 0;

    act(() => {
      secondChoice.onPress();
    });

    expect(preview.container.querySelector('[data-testid="sheet"]')).toBeNull();
    const selection = getReviewCommentSelection();
    expect(selection.target?.source).toBe("file");
    expect(selection.target?.startIndex).toBe(2);
    expect(selection.target?.endIndex).toBe(2);
    expect(harness.navigate).toHaveBeenCalledWith("ThreadReviewComment", {
      environmentId: ENVIRONMENT_ID,
      threadId: THREAD_ID,
    });

    // Re-open chooser, then change markdown prop to verify chooser resets.
    act(() => {
      harness.markdownCalls.at(-1)?.onCiteText?.("shared phrase");
    });
    expect(
      preview.container.querySelector('[data-testid="sheet"]')?.getAttribute("data-title"),
    ).toBe("Choose passage");

    preview.rerender({
      cwd: "/repo",
      environmentId: ENVIRONMENT_ID,
      markdown: "Completely new document.",
      relativePath: "docs/notes.md",
      threadId: THREAD_ID,
    });
    expect(preview.container.querySelector('[data-testid="sheet"]')).toBeNull();
  });

  it("shows Dialog.alert when no matching passage can be located", () => {
    using _preview = renderPreview({
      cwd: "/repo",
      environmentId: ENVIRONMENT_ID,
      markdown: "# Notes\n\nSome content.",
      relativePath: "docs/notes.md",
      threadId: THREAD_ID,
    });

    act(() => {
      harness.markdownCalls[0]?.onCiteText?.("text not in file");
    });

    expect(harness.alert).toHaveBeenCalledWith(
      "Unable to locate passage",
      "Select more surrounding text to annotate this passage accurately.",
    );
    expect(harness.navigate).not.toHaveBeenCalled();
    expect(getReviewCommentSelection().target).toBeNull();
  });

  it("selects lines in oversized Markdown fallback when native source rows emit source-line ids", () => {
    using _preview = renderPreview({
      cwd: "/repo",
      environmentId: ENVIRONMENT_ID,
      markdown:
        "```\nline one\nline two\nline three\n" +
        "x".repeat(LARGE_MARKDOWN_CHUNK_MAX_CHARS + 1) +
        "\n```",
      relativePath: "docs/huge.md",
      threadId: THREAD_ID,
    });

    act(() => {
      harness.sourceSurfaceProps?.onPressLine?.({
        rowId: nativeSourceRowId(2),
        gesture: "tap",
      });
    });

    expect(harness.sourceSurfaceProps?.selectedRowIds).toEqual(["source-line:2"]);
    expect(harness.selectionBarAction?.title).toBe("Line 3");
    act(() => {
      harness.selectionBarAction?.onOpenComment?.();
    });
    expect(getReviewCommentSelection().target).toMatchObject({
      source: "file",
      filePath: "docs/huge.md",
      startIndex: 2,
      endIndex: 2,
    });
    expect(harness.navigate).toHaveBeenCalledWith("ThreadReviewComment", {
      environmentId: ENVIRONMENT_ID,
      threadId: THREAD_ID,
    });
  });
});
