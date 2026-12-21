/** Match active processes to the cache family they can use. */
export function blockingProcesses(id: string, output: string): string[] {
  const family = id.startsWith("rust:") || id.includes(":rust-target:")
    ? "cargo"
    : id.startsWith("py:")
      ? "python"
      : id.includes(":python-venv:")
        ? "python-venv"
        : id.includes(":node-modules:")
          ? "node-deps"
          : id.startsWith("docker-")
            ? "docker"
            : id;
  const names: Record<string, string[]> = {
    npm: ["npm", "npx"], pnpm: ["pnpm"], yarn: ["yarn"],
    "node-deps": ["npm", "npx", "pnpm", "yarn"],
    python: ["pip", "pip3"],
    "python-venv": ["pip", "pip3", "uv", "poetry", "pdm"],
    docker: ["docker"],
    pip: ["pip", "pip3"], uv: ["uv", "uvx"],
    cargo: ["cargo", "rustc"], go: ["go", "compile", "link"],
    "go-mod": ["go"],
    conda: ["conda", "mamba"], brew: ["brew"],
    "apt-get": ["apt", "apt-get", "dpkg"], dnf: ["dnf", "rpm"],
    yum: ["yum", "rpm"], zypper: ["zypper", "rpm"],
    paccache: ["pacman", "paccache", "paru", "yay"], apk: ["apk"],
  };
  return output.split("\n").flatMap(line => {
    const match = line.trim().match(/^(\d+)\s+(\S+)\s+(\S+)/);
    if (!match || match[2].startsWith("Z")) return [];
    const [, pid, , command] = match;
    return (names[family] ?? []).includes(command) ? [`${command} (PID ${pid})`] : [];
  });
}
