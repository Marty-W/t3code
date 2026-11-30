# Thread code file annotations

Thread code file annotations lets a user open a workspace source file from an active thread, inspect syntax-highlighted numbered code lines on Android, trigger line selection or annotation actions, and confirm any attached file note reaches the thread composer draft.

## Sub-features

- `code-file-open` opens the workspace file browser from a thread and loads a source file in `source-native-code-view`.
- `code-file-actions` opens the **File actions** menu to toggle word wrap, copy the path, or copy file contents.
- `code-file-line-longpress` long-presses a code line in `source-native-code-view` on Android to enter line selection or annotation mode, and exits cleanly with Android Back.
- `code-file-annotate` attaches a code-line annotation to the active thread composer draft and preserves the file path and line range.

## How to get to it (user POV)

- Open a thread, tap the folder button (`Open files`) in the thread header, and tap a code file row in the **Files** browser.
- Tap a workspace file link inside an assistant or user message in a thread.
- Open the deep link `t3code-preview://threads/<environmentId>/<threadId>/files/<relative-path>` (optional `?line=<n>`).

## Driving it with adb

Preconditions:

- Doctor passes on `emulator-5554` and the Preview app is paired to a backend with at least one project thread containing a multi-line code file (for example `apps/mobile/app.config.ts`).
- The target thread is open on screen.

- **Open file browser.** Dump `window_dump.xml`, resolve the center of `content-desc="Open files"`, and run `adb -s emulator-5554 shell input tap <x> <y>`. The **Files** screen appears with `Search files` and file-tree rows whose `content-desc` matches each relative path.
- **Filter and open code file.** Tap `content-desc="Search files"`, run `adb -s emulator-5554 shell input text "app.config.ts"`, dump the hierarchy, resolve the row matching `content-desc="apps/mobile/app.config.ts"`, and tap it. The `ThreadFile` screen loads with the filename in the header and `resource-id="source-native-code-view"` filling the body.
- **Check file actions.** Tap `content-desc="File actions"` in the header. The anchored menu lists **Enable word wrap** (or **Disable word wrap**), **Copy path**, and **Copy contents**. Toggle word wrap and confirm the menu closes and the file redraws cleanly.
- **Long-press a code line.** Read the `bounds` of `resource-id="source-native-code-view"` from `window_dump.xml` and pick a point inside the upper third (for example `x = left + 220`, `y = top + 240`). Run `adb -s emulator-5554 shell input swipe <x> <y> <x> <y> 700`. On the base build, `FileSourceSurface` switches into selectable text mode at that line. On branches with code-file annotations enabled, the line selection or annotation action bar appears.
- **Submit or exit.** When the annotation composer opens, type a short note with `adb -s emulator-5554 shell input text "Check%sthis%sline"`, tap the submit action, return to the thread via `Navigate up`, and confirm the thread composer shows the attached context chip. When testing only base selection mode, press `adb -s emulator-5554 shell input keyevent KEYCODE_BACK` and confirm `source-native-code-view` returns at the same line.
- **Proof.** Capture `/tmp/t3code-mobile-verify/code-file-open.png`, `/tmp/t3code-mobile-verify/code-file-longpress.png`, and `/tmp/t3code-mobile-verify/code-file-after.png` alongside matching `.xml` dumps.

## Gotchas

- `source-native-code-view` renders code lines on an Android Canvas (`T3ReviewDiffView.kt`). Individual lines do not appear as child nodes in `uiautomator dump`, so line taps must compute coordinates inside the view's live `bounds`.
- On commit `4d01919e`, Android long-press in `FileSourceSurface` opens the read-only WebView text-selection view (`selectableSourceHtml`) rather than a comment composer. If you are verifying `code-file-annotate` on a branch where line annotations should exist and no annotation control appears, fail the check and report that precondition instead of treating read-only selection as a pass.
- Files larger than 1 MB show a `Partial file` notice (`Preview limited to the first 1 MB of a truncated file.`) until full text loads, and the **File actions** menu changes `Copy contents` to `Copy preview`.
- Tapping **Navigate up** while Android text-selection mode is active exits selection mode back to the numbered code rows first. A second back tap leaves the file screen.
