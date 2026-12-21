# Cache Care

Inspect developer caches and run selected cleanup actions from Paseo. A grouped dashboard shows measured disk usage, available tools, optional actions, and results. A read-only disk overview shows free space with a grayscale usage bar split by cache layer, other used space, and a hatched free-space segment with a legend, warns below 10 GiB, and maps the largest entries under `/workspace`; after cleanup it reports the measured free-space change. Search, filter by layer/type/availability/selection, and sort by size/name/layer before reviewing each selection. The cleanup plan lists selected actions with remove buttons and highlights optional selections.

Rows are labelled **Safe** or **Your call**. Optional actions stay unticked, and protected roots such as `/`, `/home/paseo`, `/opt/paseo`, `/workspace`, and `/var` are refused even if a catalog entry is wrong. Known cache roots must resolve without symlinks.

Detects npm, pip, Cargo, Go, uv, pnpm, Yarn, Conda, system package managers, Playwright/agent-browser/Copilot caches, and Docker. pyenv, ADB, and Gradle are inspection-only in this release. Workspace Rust, Node, Python, and optional project scratch artifacts are discovered under `/workspace`; old project-shaped `/tmp` copies are offered as optional Temporary actions.

Requires Paseo 0.15.4 or later. Linux is the initial target. System package cleanup needs an already privileged daemon; no automatic sudo is used. Docker requires CLI and daemon access. Visibility is limited to the daemon filesystem and mounts: a containerized daemon cannot see host paths outside `/workspace` and `/home/paseo`, and has no Docker daemon unless the socket is mounted.

Scans run on demand, with no background polling or model requests. Data stays on the daemon and connected Paseo clients. Installed environments, agent conversations and databases are excluded from automatic actions; optional Docker volume cleanup must be reviewed because volumes can hold persistent data. Keep build processes idle during cleanup. Custom cache paths and persistent history are not yet supported.
