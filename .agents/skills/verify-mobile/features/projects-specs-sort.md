# Projects, Specs, and Sort

Projects, Specs, and Sort gives `T3 Code Preview` a dedicated **Projects** workspace tab with a three-segment switcher for browsing and organizing projects, managing planning specs across linked Linear scopes, and clearing project and ticket hygiene items in both Phone stacked and Fold split-view layouts.

## Sub-features

- `projects-directory` switches to the **Projects** tab, filters by `Active`, `All`, `Clusters`, `Work`, `Personal`, and `Archived`, searches by title or path, and pins, unpins, archives, or unarchives projects inline.
- `project-detail-brief` opens a project detail screen showing `Sibling repositories` (`trackedFolders`) and `Open threads`, and triggers **Brief and iterate** to create and send a live briefing thread.
- `specs-catalog` switches to the **Specs** segment, filters by status (`Active`, `In Progress`, `Todo`, `Grilling`, `Parked`, `Canceled`, `Done`) and owning project, and opens a spec detail screen with parsed Relations child progress (`X/Y done`).
- `spec-actions` exercises **Park** and **Unpark**, **Drop** confirmation (`Drop spec`) and **Restore**, and **Resume in <project>** to open a prefilled thread draft targeting the owning project.
- `sort-hygiene` opens the **Sort** segment with its live badge count across `Mismatches`, `Stale specs`, `Triage backlogs`, and `Quiet active projects`, collapses and expands buckets independently, and verifies row removal and badge decrements after acting.
- `fold-split-view` verifies the same three segments and detail panes side by side when the display is >= 600dp wide.

## How to get to it (user POV)

- Tap the **Projects** tab in the bottom bar on Phone or the left navigation rail on Fold split-view.
- Tap the segmented switcher (`Projects`, `Specs`, `Sort`) at the top of the Projects screen.
- Tap any project row to open **Project** detail, or tap any spec row in **Specs** or **Sort** to open **Spec** detail.
- Tap **Open in Issues** on a `Triage backlogs` row in **Sort** to jump into the **Issues** tab scoped to that project.

## Driving it with adb

Preconditions:

- Doctor passes on `emulator-5554` with `com.t3tools.t3code.preview` installed and paired to an isolated local T3 backend (`10.0.2.2:<server-port>`).
- The isolated backend has active, pinned, archived, and quiet projects (with at least one tracked sibling folder) plus a configured Linear tracker connection whose scopes contain open specs, at least one spec with a `**Children:**` Relations comment, stale specs (> 14 days), and `Triage` issues.

- **Open the Projects tab.** Resolve `text="Projects"` in the bottom bar (Phone) or `content-desc="Projects"` in the left rail (Fold) and tap it. The header shows `Projects`, **Add project** (`content-desc="Add project"`), **Search projects** (`content-desc="Search projects"`), and the three segments `resource-id="projects-segment-projects"`, `resource-id="projects-segment-specs"`, and `resource-id="projects-segment-sort"` with a live numeric badge.
- **Filter, search, pin, and archive projects.** Tap `content-desc="Pin project"` and confirm the project moves under `Pinned` with `content-desc="Unpin project"`. Tap `content-desc="Archive project"`, switch to `content-desc="Archived"`, confirm the project appears with `content-desc="Unarchive project"`, and restore it. Tap `content-desc="Search projects"`, run `adb -s emulator-5554 shell input text "<query>"`, confirm the filtered row list, and tap `content-desc="Close search"`.
- **Inspect project detail and send Brief and iterate.** Tap a project row with tracked sibling folders. Confirm `Sibling repositories`, the sibling folder row with `Remove`, `Add sibling folder`, and `Open threads`. Tap `content-desc="Brief and iterate"`. A live thread opens in that project with the briefing prompt (`Give me a brief, read-only report on <project>...`) sent; pressing `adb -s emulator-5554 shell input keyevent KEYCODE_BACK` returns to project detail where the new thread appears under `Open threads`.
- **Browse Specs and open Spec detail.** Tap `resource-id="projects-segment-specs"`. Toggle status pills (`content-desc="Parked"`, `content-desc="Active"`) and project pills (`content-desc="<project>"`, `content-desc="All projects"`). Tap a spec row with child tickets. The detail screen displays the spec key, type badge, status badge, **Resume in <project>**, **Park**, **Drop**, owning project row, and **Progress** (`X/Y done`) listing each child ticket.
- **Run Park/Unpark, Drop/Restore, and Resume.** Tap `content-desc="Park"` and confirm the state badge updates to `Parked` and the button flips to `content-desc="Unpark"`; tap `content-desc="Unpark"` to restore. Tap `content-desc="Drop"`, confirm the dialog shows distinct `Cancel` and `Drop spec` buttons, tap the second `text="Drop spec"` node (button, `index=1`), confirm `Canceled` and `content-desc="Restore"`, and tap `content-desc="Restore"`. Tap `content-desc="Resume in <project>"` and confirm **New thread** opens targeting `<project>` with `Resume work on <key>: <title>` prefilled in the composer.
- **Exercise Sort buckets and badge decrement.** Navigate back to the Projects hub and tap `resource-id="projects-segment-sort"`. Verify all four collapsible bucket headers (`resource-id="sort-bucket-mismatches"`, `sort-bucket-staleSpecs`, `sort-bucket-triageBacklogs`, `sort-bucket-quietProjects`) sum to the `projects-segment-sort` badge. Act on a mismatch (`content-desc="Unarchive"`) and a quiet project (`content-desc="Archive"`) and confirm the cleared bucket drops to `0` (`No items`) and the Sort badge decrements each time. Tap `content-desc="Open in Issues"` on a triage backlog row and confirm the **Issues** tab opens scoped to that project.
- **Verify Fold split-view.** Resize the emulator display to split-view dimensions (`adb -s emulator-5554 shell wm size 1968x2184 && adb -s emulator-5554 shell wm density 420`). Switch across `projects-segment-projects`, `projects-segment-specs`, and `projects-segment-sort` while selecting a project and a spec; confirm the left rail, sidebar, and right detail pane render side by side with zero overlap. Reset display metrics during cleanup with `adb -s emulator-5554 shell wm size reset && adb -s emulator-5554 shell wm density reset`.
- **Proof.** Save before/after PNGs, XML dumps, and logcat (`projects-specs-sort-logcat.txt`) covering Phone and Fold layouts across all three segments, and confirm zero `FATAL EXCEPTION` or unhandled React Native errors in logcat.

## Gotchas

- On Fold split-view, `content-desc="Projects"` appears on both the left navigation rail and the segment switcher. Always target `resource-id="projects-segment-projects"`, `projects-segment-specs`, and `projects-segment-sort` when switching segments.
- In the Drop confirmation modal, `text="Drop spec"` matches both the dialog title (`index=0`) and the destructive confirmation button (`index=1`). Tap `index=1` (or filter by the lower `bounds` y-coordinate) to confirm the drop.
- Android `uiautomator dump` can time out and leave a stale `/sdcard/window_dump.xml` while a newly started **Brief and iterate** thread is animating its `Working / Thinking` indicator. Wait for the turn to settle (or verify via `screencap` plus the isolated SQLite `orchestration_v2_projection_threads` table) before dumping the hierarchy.
- `T3Issue` detail queries in newer T3 Code server builds alias `allLabels: labels(first: 250)`. If you test against an older local `vib-linear-shim` binary that omits `allLabels` from `T3Issue` responses, spec detail calls fail with `Linear returned an unexpected body` unless the shim (or a local test proxy in `/tmp`) mirrors `labels` to `allLabels`.
- Never copy `~/.t3/userdata/statev2.sqlite` (multi-gigabyte live DB) or run mutations against live `~/tickets`. Seed a small isolated `--base-dir` with temporary git repos and point a separate `vib-linear-shim` instance at a temporary copy of `~/tickets`.
