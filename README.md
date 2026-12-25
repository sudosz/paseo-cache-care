# Paseo Cache Care

A native Paseo maintenance panel for developer machines. Discover tools automatically, inspect measured caches, and clean an explicit selection.

## Install

```sh
paseo plugin add git:sudosz/paseo-cache-care
```

Requires Paseo 0.15.4 or later. Open **Cache Care** in the sidebar, scan the host, select actions, then review and confirm cleanup.

## Included adapters

| Layer | Tools |
| --- | --- |
| Downloads | npm, pip, Cargo, uv, pnpm, Yarn, Conda, Playwright/agent-browser/Copilot caches |
| Build | Go build cache, workspace Rust target/incremental output, Node dependencies, Python environments, one grouped Python bytecode action per workspace project |
| Temporary | Old project-shaped temp copies under `/tmp`; project-local `.runtime`/`.noop` scratch dirs |
| System | APT, DNF, YUM, Zypper, Pacman via paccache, APK, Homebrew |
| Containers | Docker build cache, dangling images, old stopped containers, dangling volumes |
| Environments | Optional Go module cleanup; pyenv detection |
| Android | ADB and Gradle detection (inspection only) |

Command availability, operating system, permissions, and cache directories are detected on demand. Unavailable adapters remain visible through **Show unavailable**. Native command sizes are shown as unknown, never as estimated reclaimed space.

## Boundaries

- Nothing runs on a schedule. Scanning does not delete files.
- Cleanup requires an explicit selection and confirmation. Scan tokens expire after five minutes and are consumed by cleanup. There is no fixed per-run action count cap; repeated folder paths discovered in a scan are collapsed to one action.
- Fixed command arguments execute without a shell. No automatic sudo.
- Known cache paths are checked for symlinks. Nested symlinks are removed rather than followed.
- Protected roots (`/`, `/home/paseo`, `/opt/paseo`, `/workspace`, `/var`, …) and workspace project roots are refused even if a future catalog entry is wrong.
- Recognized build/package processes block cleanup. This is best effort: keep agents idle; a new process could start after the check.
- Docker volumes, agent history, databases, installed Python environments, and Android device data are not deleted automatically. Dangling Docker volumes are an explicit optional action; review them first because they can contain persistent data.
- Temporary project directories under `/tmp` are optional candidates only when they are at least seven days old, contain a project manifest and a real build/dependency directory, and are not referenced by a running process. Active temp paths and symlinks are skipped.
- Workspace artifact entries (`target`, `node_modules`, `.venv`, `.runtime`, `.noop`) are optional; the UI warns when they look like installed environments or project-local data. Review before selecting.
- Homebrew cleanup, stopped-container cleanup, and dangling-volume cleanup are optional because they can remove old installed versions, writable container layers, or data volumes.
- Linux is the initial target. UI uses React Native primitives for desktop/mobile. Other platforms and native mobile rendering need wider testing.
- Visibility is limited to the daemon filesystem and its mounts. Host paths outside `/workspace` and `/home/paseo` are not visible inside a containerized Paseo daemon; a containerized daemon also has no Docker daemon/socket unless explicitly mounted. Docker adapters remain unavailable there instead of guessing.
- v0.1 project discovery scans immediate directories under `/workspace`. Custom roots, configurable retention, persistent history, environment selection, and further package managers are future work.
- Cache paths currently use common defaults; custom tool-specific cache locations are not inferred.

## Space visibility and controls

The dashboard shows total/free/used disk space and a grayscale usage bar split into measured cache layers, other used space, and a hatched free-space segment with a legend. Hover or tap a segment or legend item for its size, share of disk, and plain-language meaning; the bar exposes a progressbar summary for assistive tech. It warns below 10 GiB free or at 90% used and offers safe-cache selection, lists the largest entries under `/workspace` as a read-only size map, and reports measured free-space change after cleanup. These checks never delete anything.

Filter by layer, type (Safe / Your call / Inspection), availability, or selected items via the compact Filters control in the list header; search by name, layer, or path; and sort by clicking Name, Layer, or Size column headers. Layer chips show counts. The cleanup plan lists selected actions with remove buttons and highlights optional selections.

Rows are labelled **Safe** or **Your call**; optional actions start unticked and are never selected by “Select all visible” as safe-only; “Select non-optional” selects safe actions only. “Select all visible” includes optional actions explicitly.


## Develop

```sh
npm ci
npm run typecheck
npm test
```

Each adapter declares its layer, availability requirements, scope, and fixed command or cache path in `server/catalog.ts`. New destructive actions require tests and an explicit description of their effects.

MIT licensed.
