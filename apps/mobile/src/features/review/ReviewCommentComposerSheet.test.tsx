/* oxlint-disable t3code/no-mock-soup-in-tests -- pre-existing React Native jsdom test predating no-mock-soup-in-tests */
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import {
  COMPOSER_CONTEXT_REVIEW_DIFF_MAX_CHARS,
  EnvironmentId,
  ReviewCommentContextRecord,
  ThreadId,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";

type ControlPillProps = {
  readonly accessibilityLabel?: string;
  readonly label?: string;
  readonly variant?: string;
  readonly disabled?: boolean;
  readonly onPress?: () => void;
};

const mocks = vi.hoisted(() => ({
  goBack: vi.fn(),
  appendReviewCommentToDraft: vi.fn((..._args: unknown[]) => true),
  headerTitle: null as string | null,
  inputPlaceholder: null as string | null,
  changeText: null as ((text: string) => void) | null,
  primaryButton: null as ControlPillProps | null,
}));

vi.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ goBack: mocks.goBack }),
}));
vi.mock("expo-paste-input", () => ({
  TextInputWrapper: ({ children }: { children?: ReactNode }) => children,
}));
vi.mock("react-native", () => ({
  ScrollView: ({ children }: { children?: ReactNode }) => children,
  View: ({ children }: { children?: ReactNode }) => children,
  useWindowDimensions: () => ({ width: 390, height: 844 }),
}));
vi.mock("../../components/ui/Dialog", () => ({ alert: vi.fn() }));
vi.mock("../../components/ui/FilePreviewModal", () => ({ FilePreviewModal: () => null }));
vi.mock("../../components/ui/AppText", () => ({
  AppText: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
  AppTextInput: (props: { placeholder?: string; onChangeText: (text: string) => void }) => {
    mocks.inputPlaceholder = props.placeholder ?? null;
    mocks.changeText = props.onChangeText;
    return null;
  },
}));
vi.mock("../../components/ui/KeyboardSheetBody", () => ({
  KeyboardSheetBody: (props: { children?: ReactNode; toolbar?: ReactNode }) => (
    <>
      {props.children}
      {props.toolbar}
    </>
  ),
}));
vi.mock("../../components/ui/SheetHeader", () => ({
  SheetHeader: (props: { title: string }) => {
    mocks.headerTitle = props.title;
    return null;
  },
}));
vi.mock("../../components/ComposerAttachmentStrip", () => ({
  ComposerAttachmentStrip: () => null,
}));
vi.mock("../../components/ui/ControlPill", () => ({
  ControlPill: (props: ControlPillProps) => {
    if (props.variant === "primary") {
      mocks.primaryButton = props;
    }
    return null;
  },
}));
vi.mock("../threads/ComposerAttachmentButton", () => ({
  ComposerAttachmentButton: ({ children }: { children?: ReactNode }) => children,
}));
vi.mock("../../state/preferences", () => ({
  loadResizeImageAttachments: vi.fn(() => Promise.resolve(true)),
}));
vi.mock("../../lib/composerImages", () => ({
  convertPastedImagesToAttachments: vi.fn(),
  pickComposerImages: vi.fn(),
}));
vi.mock("../../lib/useNativePaste", () => ({ useNativePaste: () => vi.fn() }));
vi.mock("../../state/use-composer-drafts", () => ({
  scheduleUnusedComposerAttachmentCleanup: vi.fn(),
}));
vi.mock("../../state/use-remote-environment-registry", () => ({
  setPendingConnectionError: vi.fn(),
}));
vi.mock("../../state/use-thread-composer-state", () => ({
  appendReviewCommentToDraft: mocks.appendReviewCommentToDraft,
}));
vi.mock("../settings/appearance/useAppearanceCodeSurface", () => ({
  useAppearanceCodeSurface: () => ({
    codeSurface: { fontSize: 13, rowHeight: 20 },
  }),
}));
vi.mock("../settings/appearance/AppearancePreferencesProvider", () => ({
  useAppearancePreferences: () => ({ themeAppearance: "dark" }),
}));
vi.mock("./reviewDiffRendering", () => ({
  changeTone: () => "",
  DiffTokenText: () => null,
  ReviewChangeBar: () => null,
}));
vi.mock("./highlightReviewSelectedLines", () => ({
  highlightReviewSelectedLines: () => ({}),
}));

import {
  buildFileCommentTarget,
  clearReviewCommentTarget,
  getReviewCommentSelection,
  reviewCommentSelectionScope,
  setReviewCommentTarget,
  type ReviewCommentTarget,
} from "./reviewCommentSelection";
import { ReviewCommentComposerSheet } from "./ReviewCommentComposerSheet";

const ENVIRONMENT_ID = EnvironmentId.make("env-1");
const THREAD_ID = ThreadId.make("thread-1");
const decodeReviewCommentRecord = Schema.decodeSync(ReviewCommentContextRecord);
const SCOPE = reviewCommentSelectionScope(1, "env-1:thread-1", {
  id: "section-1",
  content: "content-1",
})!;

function makeDiffTarget(): ReviewCommentTarget {
  return {
    sectionId: "section-1",
    sectionTitle: "Working tree",
    filePath: "src/app.ts",
    startIndex: 0,
    endIndex: 0,
    lines: [
      {
        kind: "line",
        id: "line-1",
        change: "add",
        oldLineNumber: null,
        newLineNumber: 4,
        oldPosition: 4,
        newPosition: 4,
        content: "const limit = 4;",
        additionTokenIndex: 0,
        deletionTokenIndex: null,
        comparison: null,
      },
    ],
  };
}

function renderSheet() {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement("div");
  const root = createRoot(container);
  act(() => {
    root.render(
      <ReviewCommentComposerSheet
        route={{
          params: { environmentId: ENVIRONMENT_ID, threadId: THREAD_ID },
        }}
      />,
    );
  });
  return {
    [Symbol.dispose]: () => act(() => root.unmount()),
  };
}

beforeEach(() => {
  clearReviewCommentTarget();
  mocks.goBack.mockReset();
  mocks.appendReviewCommentToDraft.mockReset();
  mocks.headerTitle = null;
  mocks.inputPlaceholder = null;
  mocks.changeText = null;
  mocks.primaryButton = null;
});

describe("ReviewCommentComposerSheet", () => {
  it("submits a file annotation with a blank note using Quote and returns to the viewer", () => {
    setReviewCommentTarget(
      SCOPE,
      buildFileCommentTarget({
        filePath: "src/app.ts",
        contents: "one\ntwo\nthree\nconst retry = 2;\nfive",
        startLine: 4,
        endLine: 4,
      }),
    );

    using _sheet = renderSheet();

    expect(mocks.headerTitle).toBe("Annotate");
    expect(mocks.inputPlaceholder).toBe("Add an optional note...");
    expect(mocks.primaryButton?.label).toBe("Quote");
    expect(mocks.primaryButton?.accessibilityLabel).toBe("Quote");
    expect(mocks.primaryButton?.disabled).toBe(false);

    act(() => {
      mocks.primaryButton?.onPress?.();
    });

    expect(mocks.appendReviewCommentToDraft).toHaveBeenCalledTimes(1);
    const appended = mocks.appendReviewCommentToDraft.mock.calls[0]?.[0] as {
      environmentId: EnvironmentId;
      threadId: ThreadId;
      draft: { text: string; records: ReadonlyArray<ReviewCommentContextRecord> };
    };
    expect(appended.environmentId).toBe(ENVIRONMENT_ID);
    expect(appended.threadId).toBe(THREAD_ID);

    expect(appended.draft.records).toHaveLength(1);
    const validated = decodeReviewCommentRecord(appended.draft.records[0]!);
    expect(validated).toEqual(
      expect.objectContaining({
        kind: "review-comment",
        label: "app.ts L4",
        sectionId: "file:src/app.ts",
        sectionTitle: "File excerpt",
        filePath: "src/app.ts",
        startIndex: 3,
        endIndex: 3,
        rangeLabel: "L4",
        text: "",
        diff: "const retry = 2;",
        fenceLanguage: "ts",
      }),
    );
    expect(getReviewCommentSelection().target).toBeNull();
    expect(mocks.goBack).toHaveBeenCalledTimes(1);
  });

  it("switches a file annotation button to Comment when a note is typed and preserves literal markup", () => {
    setReviewCommentTarget(
      SCOPE,
      buildFileCommentTarget({
        filePath: "src/app.ts",
        contents: `one\n${"x".repeat(40_000)}\nthree\nfour`,
        startLine: 2,
        endLine: 3,
      }),
    );

    using _sheet = renderSheet();

    expect(mocks.primaryButton?.label).toBe("Quote");

    act(() => {
      mocks.changeText?.("Keep </review_comment> intact.");
    });

    expect(mocks.primaryButton?.label).toBe("Comment");
    expect(mocks.primaryButton?.accessibilityLabel).toBe("Comment");
    expect(mocks.primaryButton?.disabled).toBe(false);

    act(() => {
      mocks.primaryButton?.onPress?.();
    });

    expect(mocks.appendReviewCommentToDraft).toHaveBeenCalledTimes(1);
    const appended = mocks.appendReviewCommentToDraft.mock.calls[0]?.[0] as {
      draft: { text: string; records: ReadonlyArray<ReviewCommentContextRecord> };
    };
    expect(appended.draft.records).toHaveLength(1);
    const validated = decodeReviewCommentRecord(appended.draft.records[0]!);
    expect(validated).toEqual(
      expect.objectContaining({
        sectionId: "file:src/app.ts",
        rangeLabel: "L2 to L3",
        text: "Keep </review_comment> intact.",
        fenceLanguage: "ts",
      }),
    );
    expect(validated.diff.length).toBeLessThanOrEqual(COMPOSER_CONTEXT_REVIEW_DIFF_MAX_CHARS);
    expect(mocks.goBack).toHaveBeenCalledTimes(1);
  });

  it("keeps diff comments disabled and blocks submission when the note is blank", () => {
    setReviewCommentTarget(SCOPE, makeDiffTarget());

    using _sheet = renderSheet();

    expect(mocks.headerTitle).toBe("Add Comment");
    expect(mocks.inputPlaceholder).toBe("Leave a comment...");
    expect(mocks.primaryButton?.label).toBe("Comment");
    expect(mocks.primaryButton?.accessibilityLabel).toBe("Comment");
    expect(mocks.primaryButton?.disabled).toBe(true);

    act(() => {
      mocks.primaryButton?.onPress?.();
    });

    expect(mocks.appendReviewCommentToDraft).not.toHaveBeenCalled();
    expect(mocks.goBack).not.toHaveBeenCalled();
  });
});
