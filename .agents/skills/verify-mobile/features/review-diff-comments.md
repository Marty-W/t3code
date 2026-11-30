# Review diff comments

Review diff comments lets a user open a thread's **Review changes** screen, inspect changed files in the native diff view, select a single line or a multi-line range, write a comment in **Add Comment**, and confirm the saved comment updates both the review header count and the thread composer draft.

## Sub-features

- `review-open` opens `ThreadReview` from a thread's **Git controls** menu and renders changed files inside `review-native-diff-view`.
- `review-section-switch` switches diff scope (**Changes**, **Uncommitted**, **Latest turn**, or individual turns) and **Hide test files** via **Select diff**.
- `review-single-line-comment` taps one diff line to open **Add Comment** (`ReviewCommentComposerSheet`), enters text, and submits it to the thread draft.
- `review-range-comment` long-presses a start diff line, taps an end diff line to show `Comment on <range>`, opens **Add Comment**, and submits a range comment.
- `review-comment-composer-proof` confirms the submitted comment increases the review comment count and appears in the thread composer context back on the thread screen.

## How to get to it (user POV)

- Open a thread backed by a Git repository with at least one uncommitted change or turn diff, tap **Git controls** in the thread header, and tap **Review changes**.
- Open the deep link `t3code-preview://threads/<environmentId>/<threadId>/review`.

## Driving it with adb

Preconditions:

- Doctor passes on `emulator-5554` and the Preview app is paired to a backend whose active thread points at a Git worktree with at least one modified file (multiple changed lines for `review-range-comment`).
- The target thread is open on screen.

- **Open Review changes.** Dump `window_dump.xml`, resolve `content-desc="Git controls"`, tap it, dump again, and tap `text="Review changes"`. The review screen opens with `resource-id="review-native-diff-view"` and a header button `content-desc="Select diff"`.
- **Verify diff section menu.** Tap `content-desc="Select diff"` to confirm **Changes**, **Uncommitted**, **Latest turn**, and **Hide test files** are listed, then choose the section containing your diff (or press `KEYCODE_BACK` to keep the active section).
- **Start single-line comment.** Read `bounds` of `resource-id="review-native-diff-view"` from `window_dump.xml`. Tap a diff code line inside the bounds (below the first file header bar, for example `x = left + 260`, `y = top + 340`). The **Add Comment** screen opens with a `Line <n>` badge, the file path, a code snippet preview, an input with placeholder `Leave a comment...`, and a disabled `content-desc="Comment"` button.
- **Enter and submit comment.** Tap the `Leave a comment...` input and run `adb -s emulator-5554 shell input text "Check%sedge%scase"`. Confirm `content-desc="Comment"` becomes enabled, then tap it. The sheet dismisses back to the diff view and the review header subtitle updates with `1 comment`.
- **Select a multi-line range.** Inside `review-native-diff-view` bounds, long-press a start diff line with `adb -s emulator-5554 shell input swipe <x> <y1> <x> <y1> 700`. The bottom action bar appears with text `Select range end`. Tap an end line lower in the same file (`adb -s emulator-5554 shell input tap <x> <y2>`). The action bar text changes to `Comment on <range>` (for example `Comment on Lines 12-15`). Tap that action pill to open **Add Comment**, enter a second comment, and tap `content-desc="Comment"`.
- **Confirm side effect in thread composer.** Tap `content-desc="Navigate up"` to return to the thread screen. Confirm the thread composer displays the pending review comment context card or chip and survives scrolling without disappearing.
- **Proof.** Save `/tmp/t3code-mobile-verify/review-diff.png`, `/tmp/t3code-mobile-verify/review-range-bar.png`, `/tmp/t3code-mobile-verify/review-comment-sheet.png`, and `/tmp/t3code-mobile-verify/review-thread-draft.png` with matching `.xml` dumps.

## Gotchas

- `review-native-diff-view` draws file headers, line numbers, and diff rows on an Android Canvas (`T3ReviewDiffView.kt`). Tapping a file header row toggles collapse instead of opening **Add Comment**. If a tap collapses a file, adjust `y` downward by 100 to 150 pixels to land on a code line.
- Range selection works only within a single file. Long-pressing a line in one file and tapping a line in another file opens a single-line comment on the second file instead of completing the range.
- A thread with no turn diffs and a clean worktree shows `No review diffs` (`This thread has no ready turn diffs and the worktree diff is empty.`). Create a real tracked file edit in the thread's worktree before running this journey.
- Submitting a review comment appends it to the thread's local composer draft (`appendReviewCommentToDraft`). It does not send a message to the agent until the user sends the composer draft.
