# Thread markdown file annotations

Thread markdown file annotations lets a user open a markdown document from an active thread, switch between raw **Source** and rendered **Preview** views, interact with rendered links or text selections, and verify markdown annotation attachments in the thread composer draft.

## Sub-features

- `md-file-open` opens a `.md` file from a thread in `Source` mode by default.
- `md-file-preview-toggle` switches between **Preview** (`FileMarkdownPreview`) and **Source** (`SourceFileSurface`) through **File actions**.
- `md-file-links` opens relative workspace file links or assistant citations from rendered markdown.
- `md-file-annotate` selects or annotates a markdown passage or block and attaches the annotation to the active thread composer draft.

## How to get to it (user POV)

- Open a thread, tap `Open files` in the thread header, and tap a `.md`, `.mdx`, `.markdown`, `.mdown`, or `.mkd` file in the **Files** browser.
- Tap a link to a markdown file inside a thread message.
- Open the deep link `t3code-preview://threads/<environmentId>/<threadId>/files/<relative-path>.md`.

## Driving it with adb

Preconditions:

- Doctor passes on `emulator-5554` and the Preview app is paired to a backend with a project thread containing a markdown file (for example `README.md` or `apps/mobile/README.md`).
- The target thread is open on screen.

- **Open markdown file.** Tap `content-desc="Open files"`, filter for `README.md` via `content-desc="Search files"`, and tap the `content-desc="README.md"` row. The `ThreadFile` screen opens with `README.md` in the header and raw markdown lines in `source-native-code-view`.
- **Switch to Preview mode.** Tap `content-desc="File actions"` in the header, then tap the menu item with `text="Preview"`. `FileMarkdownPreview` renders formatted headings, paragraphs, code blocks, and links instead of numbered source lines.
- **Inspect rendered content.** Dump `window_dump.xml` and capture `/tmp/t3code-mobile-verify/md-preview.png`. Confirm the rendered markdown text nodes are present and `source-native-code-view` is no longer shown.
- **Trigger selection or annotation.** Resolve a visible paragraph or heading node from `window_dump.xml` and run `adb -s emulator-5554 shell input swipe <x> <y> <x> <y> 700` to trigger native text selection or an annotation action bar. On branches with markdown annotations enabled, trigger the annotate action, enter a note with `adb -s emulator-5554 shell input text "Clarify%sthis%ssection"`, submit, and return to the thread to verify the attached context chip in the composer draft.
- **Switch back to Source mode.** Tap `content-desc="File actions"`, then tap `text="Source"`. The numbered `source-native-code-view` returns cleanly without losing the header or crashing.
- **Proof.** Save `/tmp/t3code-mobile-verify/md-source.png`, `/tmp/t3code-mobile-verify/md-preview.png`, `/tmp/t3code-mobile-verify/md-action.png`, and matching `.xml` dumps under `/tmp/t3code-mobile-verify/`.

## Gotchas

- Markdown files open in **Source** mode by default in `ThreadFilesRouteScreen.tsx` (`defaultViewMode` returns `"preview"` only for `.htm`, `.html`, `.pdf`, images, video, audio, `.epub`, and delimited tables). Always switch to **Preview** through **File actions** before testing rendered markdown behavior.
- YAML frontmatter at the top of a markdown file is masked by `maskMarkdownFrontmatter` in **Preview** mode, so frontmatter keys appear only in **Source** mode.
- Any markdown file with a single chunk larger than `LARGE_MARKDOWN_CHUNK_MAX_CHARS` falls back automatically to `SourceFileSurface` even in **Preview** mode. Use a normal-sized markdown file when verifying `FileMarkdownPreview`.
- On commit `4d01919e`, `FileMarkdownPreview` supports native text selection and assistant citation quotes (`Comment on quote` on `t3-citation:` links) but does not expose a general markdown-file annotation composer. If a verification run targets `md-file-annotate` and no annotation action appears, report the failure with the unmet precondition instead of passing on copy/selection alone.
