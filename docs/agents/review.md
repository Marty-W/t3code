# Review

How a change to this repo is checked before it lands. The order is fixed: the checks, then the verify skill when the repo has one, then AI review, then the user's own read.

## Checks

`pnpm check:changed` runs the checks for touched workspaces; it passes before review starts. A playbook or reviewer can ask for one of these by name:

| Check         | How to run it                       | What it catches                                      |
| ------------- | ----------------------------------- | ---------------------------------------------------- |
| `no-comments` | the `no-comments` skill on the diff | comments that narrate the change or restate the code |
| `typecheck`   | `pnpm typecheck`                    | TypeScript and Effect type errors across workspaces  |
| `lint`        | `pnpm lint`                         | lint and unused disable directive errors             |
| `fmt`         | `pnpm fmt:check`                    | formatting drift                                     |
| `test`        | `pnpm test`                         | unit and browser test regressions                    |
| `lint:mobile` | `pnpm lint:mobile`                  | mobile native static check issues                    |

## Verify skill

`.agents/skills/verify-mobile/SKILL.md` drives and proves Android fork UI changes on device or preview.

A failing verify skill blocks landing. A change to a feature the verify skill maps updates that feature's file in the same change; the reviewer flags a missing update.

## Risky paths

The paths where a change needs extra care, and why. A change that touches one also runs t3-pstack's `blast-radius`:

- `apps/server/src/auth/` and `apps/server/src/secrets/`: server authentication, pairing tokens, and secret storage.
- `apps/server/src/storageCleanup.ts`: automatic git worktree deletion rules.
- `packages/contracts/src/`: shared wire protocol and settings schemas consumed by server, web, desktop, and mobile.

## Test conventions

Workspace unit tests live beside source files as `*.test.ts` / `*.test.tsx`, and browser tests as `*.browser.test.tsx`. Mobile behavior and end-to-end checks live under `scripts/mobile-behavior.ts` and `scripts/mobile-e2e.ts`.

Judgement rules that come up in review go to `CODING_STANDARDS.md`, added when Martin settles the first one; this file does not hold them.
