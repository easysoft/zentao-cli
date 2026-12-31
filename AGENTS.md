# AGENTS.md

## Project Overview

zentao-cli is a CLI tool for ZenTao (禅道) project management system. It wraps ZenTao's RESTful API v2, providing command-line access to products, projects, bugs, tasks, stories, test cases, and other modules. It is also AI-agent-friendly and can run as an MCP server.

For user-facing documentation see [README.md](./README.md), [CLI 核心功能](./docs/cli-usage.md), and [docs/](./docs/).

## Commands

```bash
bun run dev            # Run in dev mode
bun run build          # Build (minified) → dist/index.js
bun run build:sf       # Build current-platform standalone binary → release/
bun run build:sf -- --targets=all  # Build mainstream standalone binaries → release/
bun test               # Run all tests
bun test tests/<file>  # Run a single test file
bun run check:quick    # Lint changes since HEAD, run affected tests and typecheck
bun run check          # Full local checks, build and CLI smoke test
bun run check:staged   # Full check of the staged tree for reuse by pre-push
bun run check:release  # Full checks plus standalone, npm, site and WorkBuddy validation
```

## Development workflow

- Keep `main` releasable. Routine fixes, documentation and small features can go directly on `main`. Use a short-lived branch for SDK upgrades, complex features, breaking changes, large refactors and changes to authentication or write behavior. Use separate worktrees for concurrent tasks.
- Run targeted tests or `bun run check:quick` while developing. Run `bun run check` when a feature is complete and after integrating branches. When preparing a commit, review the staged diff and use `bun run check:staged` for this full check. Recheck if the staged tree changes.
- Get an independent review of complex changes in a separate Codex session or from another maintainer. Prefer a PR for breaking changes and large refactors. External contributions go through PRs. Review and test the proposed merge locally before merging.
- Enable the [pre-push hook](./docs/development.md#本地检查) once per clone. It checks the commit sent to `main` and can reuse a matching isolated check for one hour. Fix failures before pushing. GitHub UI merges do not run local hooks. Do not rely on GitHub Actions.
- Only push, open or merge a PR, or publish with explicit user authorization.

## Architecture

See the [implementation guide](./docs/implementation.md). Run `bun scripts/architecture.ts` for the current file-level runtime dependency graph.

### Core Abstraction: zentao-api SDK

The ZenTao API layer (HTTP client, module registry, request resolution, response
extraction, data utilities, error types) lives in the external [`zentao-api`](https://github.com/easysoft/zentao-api)
package. The CLI consumes it and focuses on CLI/MCP concerns (argv parsing,
rendering, help, config, auth flow).

- `zentao-api` — `ZentaoClient`, high-level `request()`, built-in module registry
  (`getModule`/`getModuleNames`/`getModuleAction`), data utils and `ZentaoError`.
- `src/modules/helper.ts` — Thin wrappers over the SDK registry accessors plus
  branded metadata and SDK compatibility rules for attachment IDs and upload batches.
- `src/modules/cli-input.ts` parses CLI values. `src/modules/params.ts` normalizes aliases and validates prepared parameters for both CLI and MCP.
- `src/modules/executor.ts` — Calls SDK `request()` (autoFill/throwOnFail) and
  passes unified list/single processing options; CLI supplies HTML→Markdown converters.
- `src/errors.ts` — CLI `ZentaoError`/`formatError` plus `mapSdkError` to map SDK
  errors (string codes) to CLI E-codes (Chinese messages).
- `src/api/index.ts` — Re-exports the SDK `ZentaoClient` and adds `createClient`
  (positional-arg wrapper) and `getServerConfig` helper.

### Key Source Layout

```
src/
├── index.ts               # CLI entry (Commander)
├── errors.ts              # CLI ZentaoError codes + mapSdkError
├── commands/              # Subcommand registrations & handlers
│   ├── register-modules.ts  # Dynamic module→subcommand mapping
│   ├── module-handler.ts    # Execute module commands & render output
│   └── ...                  # login, config, profile, mcp, etc.
├── api/index.ts           # SDK ZentaoClient re-export + createClient/getServerConfig
├── modules/               # Action contracts, parameter validation and request execution
├── auth/                  # Login flow & credential prompting
├── config/                # Persistent profile/config state
├── mcp/                   # MCP server (tools + lifecycle)
├── types/                 # Shared TS types (re-export SDK types + CLI config/commands)
└── utils/                 # Formatting, rendering, data processing, HTML→MD, etc.
```

## Testing

- **Framework**: Bun's built-in test runner (`bun test`).
- **Test files**: `tests/*.test.ts` — naming convention `<subject>.test.ts`.
- **Helpers**: `tests/helpers.ts`.
- For connection tests during development, you can use the test environment settings in `.env.test`. If the file is missing, you can ask the user to create it and add the connection details.

## Build & Distribution

- `bin/zentao.js` — npm global install entry shim → `dist/index.js`.
- `bun run build:sf` — standalone binary for the current platform, output to `release/`.
- `bun run build:sf -- --targets=all` — standalone binaries for mainstream macOS/Linux/Windows targets.
- `bun run build:sf -- --targets=linux-x64,darwin-arm64 --outdir ./artifacts` — custom target list and output directory.
- Published to npm as `zentao-cli`; `files` includes `bin/`, `dist/`, `skills/`.

## Release

Prepare releases from `main` using the project [release skill](./.agents/skills/release/SKILL.md). Run `bun run check:release` on the final release files. A failed check blocks the release commit, tag and publication.

## Code Conventions

- **Development runtime**: Bun. Published npm builds run on Node.js 18 or newer. TypeScript uses an ESNext target and bundler module resolution.
- **Language**: Code and comments in English; user-facing CLI strings in Chinese (简体中文).
- **Error handling**: All domain errors use `ZentaoError` with structured codes from `src/errors.ts`. Never throw raw strings.
- **Imports**: Use `.js` extension in import paths (ESM): `import { foo } from './bar.js'`.
- **Module definitions**: Provided by `zentao-api`. To add/override a module or action at runtime, use the SDK's `defineModules`/`defineModuleActions`/`extendModuleAction`.
- **Commit messages**: Must be in English. First line uses `*`/`+`/`-` prefix, no emoji. `*` = change; `+` = addition; `-` = removal.
  Reference related pull requests or issues by number whenever possible (e.g., `PR #19` or `#33`).
- **Config file env var**: `ZENTAO_CONFIG_FILE` — custom config file path (alternative to `--config` flag).
