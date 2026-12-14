# T3 Code Preview Android verification map

This directory is the maintained verification map for user-facing flows in the standalone `T3 Code Preview` Android APK (`com.t3tools.t3code.preview`). Read this index before driving the app, then follow the matching feature file.

## Baseline preconditions

- Export `JAVA_HOME`, `ANDROID_HOME`, `ANDROID_SDK_ROOT`, and `PATH` as listed in [`../SKILL.md`](../SKILL.md).
- Keep `iat255-api35` booted as `emulator-5554` with `com.t3tools.t3code.preview` installed.
- Run the Doctor check from [`../SKILL.md`](../SKILL.md) and confirm `emulator-5554` is online, `com.t3tools.t3code.preview` is installed, and `com.t3tools.t3code.preview.MainActivity` is focused.
- Save all screenshots, XML dumps, and logs under `/tmp/t3code-mobile-verify/`.
- For journeys that require a workspace, threads, files, or diffs, run an isolated local T3 backend (never `~/.t3/userdata`) reachable from the emulator at `10.0.2.2:<port>` and pair the Preview app to it.
- Never stop or restart an emulator that was already running before your run began.

## Driving conventions

- Start every recipe from its stated preconditions.
- Resolve tap targets from a fresh `uiautomator dump` by `content-desc`, `text`, or `resource-id` before running `adb -s emulator-5554 shell input tap <x> <y>`.
- Treat quoted UI strings (`Add environment`, `Open files`, `File actions`, `Git controls`, `Review changes`, `Add Comment`) as literal labels from `apps/mobile/src`.
- For canvas-drawn native views (`source-native-code-view` and `review-native-diff-view`), resolve the view `bounds` from `window_dump.xml` before computing an in-bounds tap or long-press point.
- Keep `/tmp/t3code-mobile-verify/` proof files intact after cleanup.

## Proof and skip reporting

- Capture both the action and the resulting state as PNG screenshots and UI XML dumps.
- Confirm visible app identity (`NIGHTLY` badge or `com.t3tools.t3code.preview` package in `window_dump.xml`).
- Verify persistence or downstream side effects, such as a paired environment remaining connected after relaunch or a comment appearing in the thread composer draft.
- Record the feature ID and entry point alongside each artifact name.
- If a precondition or UI control is missing on the current branch, report a failure with the attempted command and the unmet precondition. Do not weaken the journey or mark a skipped path verified.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the user-visible behavior. It then uses four H2 sections in this order.

1. `Sub-features` lists short IDs with one line for each behavior.
2. `How to get to it (user POV)` lists every user entry point.
3. `Driving it with adb` starts with `Preconditions:` and uses labeled bullets that pair each user action with an exact command and observable result.
4. `Gotchas` lists traps that can waste or invalidate a verification run.

## Features

- [App launch and pairing](./app-launch-and-pairing.md) covers cold launch, empty state identity, opening **Add environment**, and pairing against a local backend.
- [Thread code file annotations](./thread-code-file-annotations.md) covers opening a workspace code file from a thread, switching word wrap or line selection, and verifying code-line annotation behavior on Android.
- [Thread markdown file annotations](./thread-markdown-file-annotations.md) covers opening a workspace markdown file, toggling **Preview** and **Source** modes, and verifying markdown annotation behavior on Android.
- [Review diff comments](./review-diff-comments.md) covers opening **Review changes** from a thread, selecting a single line or line range in the native diff view, submitting a comment, and verifying it in the thread composer draft.
- [Projects, Specs, and Sort](./projects-specs-sort.md) covers the **Projects** workspace tab, 3-segment switcher (`Projects`, `Specs`, `Sort`), project pin/archive/briefing flows, spec Relations progress with `Resume`/`Park`/`Drop`, live Sort hygiene buckets, and Fold split-view verification.
