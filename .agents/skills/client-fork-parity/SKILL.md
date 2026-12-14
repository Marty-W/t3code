---
name: client-fork-parity
description: Keep custom fork features aligned across apps/mobile and apps/web/apps/desktop in t3code. Use when adding or modifying custom fork features, running a nightly rebase of the unified fork branch, or auditing sibling fork branches for unported features.
---

# Client fork parity

Keep custom features in Martin's `t3code` fork aligned across `apps/mobile` and `apps/web` / `apps/desktop` while keeping stock `apps/server`, `packages/contracts`, and `T3-Code.AppImage` untouched.

## 1. Extract domain logic to `packages/client-runtime` first

Before writing UI in either client, place UI-agnostic logic—parsers, catalog builders, filters, formatters, diff helpers, and storage-agnostic Atom stores—under `packages/client-runtime/src/` with explicit subpath exports in `packages/client-runtime/package.json`.

- Use `gt-i18n` (`mFallback`, `msg`, `M`) inside `packages/client-runtime` so both `apps/mobile` (`gt-react-native`) and `apps/web` (`gt-react`) share localized helpers without cross-client imports.
- Parameterize Atom store mutators on `AtomRegistry.AtomRegistry` rather than importing an app singleton.
- Leave `apps/server` and `packages/contracts` unchanged unless the feature strictly requires a server wire change; custom desktop UI ships as a synced web bundle over stock `T3-Code.AppImage` and stock `t3code.service`.

**Done when:** both clients import shared logic from `@t3tools/client-runtime/*` with zero duplicated parsers, state machines, or formatters.

## 2. Record an explicit parity decision

For every custom feature in scope, decide and state the outcome for both `apps/mobile` and `apps/web` / `apps/desktop` before coding and in the final report:

- **Both clients:** implement matching flows on both surfaces over the shared `packages/client-runtime` module.
- **Single-client exclusion:** name the concrete reason the other surface does not need the change (for example, Android Fold touch chrome / `PROCESS_TEXT`, or a capability the other surface already provides upstream).

**Done when:** every feature in the task has either matching implementations on both clients or an explicit, reasoned exclusion.

## 3. Verify every touched surface and deploy

Run the automated and live checks for each surface you changed:

- **Shared / all changes:** `pnpm check:changed` and `pnpm run i18n:check`; when changing `packages/client-runtime`, also run the affected `apps/mobile` unit tests (`pnpm --filter @t3tools/mobile exec vp test run <paths>`).
- **Mobile UI (`apps/mobile`):** verify on the Android emulator using [verify-mobile](../verify-mobile/SKILL.md).
- **Web / desktop UI (`apps/web`):** verify in an isolated dev client using [test-t3-app](../test-t3-app/SKILL.md). Once landed on the fork branch, deploy and sync `~/.local/share/t3code/custom-web` across `thebox` and `theslab` with `just --justfile ~/agents/justfile t3-web-deploy` (roll back with `--restore`) and confirm alignment with `just --justfile ~/agents/justfile parity`.

**Done when:** automated checks (`pnpm check:changed`, `pnpm run i18n:check`) and the matching live client verification pass for every touched surface.

## 4. Rebase on the unified fork branch

Keep mobile and web/desktop fork commits on the single unified fork branch (`feat/android-file-annotations` in `~/code/personal/t3code`, or its active integration branch) rather than maintaining divergent mobile-only and web-only forks.

1. Fetch `upstream` and rebase the unified fork branch onto the target nightly tag matching `t3code.service` and stock `T3-Code.AppImage`.
2. Preserve `packages/client-runtime` ownership when resolving conflicts so neither client re-forks shared helpers.
3. Run `pnpm check:changed` and `pnpm run i18n:check`.
4. Re-deploy the web bundle (`just --justfile ~/agents/justfile t3-web-deploy`) and rebuild/verify the Android Preview APK (`verify-mobile`) whenever mobile files changed.

**Done when:** the rebased unified branch passes `pnpm check:changed`, `i18n:check`, and live verification/deploy for every changed surface.

## 5. Audit sibling fork branches for parity drift

When auditing fork branches or finishing a parallel feature train:

1. List active local fork branches and inspect custom commits ahead of `upstream/main`:
   ```bash
   git -C ~/code/personal/t3code for-each-ref --sort=-committerdate --format='%(refname:short) %(objectname:short) %(subject)' refs/heads/
   git -C ~/code/personal/t3code log --oneline upstream/main..<branch>
   ```
2. Classify every custom feature across all active branches into one of four buckets:
   - **Ported:** implemented on both `apps/mobile` and `apps/web` over shared `packages/client-runtime`.
   - **Already upstream:** one client was catching up to a feature the other client already ships.
   - **Platform-only exclusion:** touch/OS-specific chrome or affordance that does not apply to the other surface.
   - **Unported gap:** custom feature present on one client and missing on the other.
3. File a follow-up `vib` ticket (`vib intake` or `vib spec`) for every unported gap, naming the source commits and the pure modules to move into `packages/client-runtime`.

**Done when:** every active local fork branch is classified in the audit summary and every unported gap has a filed `vib` ticket ID.
