/// <reference types="node" />
import { access, lstat, readFile, readdir, readlink } from "node:fs/promises";
import { constants } from "node:fs";
import { join } from "node:path";

/** Only old project-shaped temp copies are candidates; recent temp work stays untouched. */
export const TEMP_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const PROJECT_MARKERS = [
  "Cargo.toml",
  "package.json",
  "pyproject.toml",
  "go.mod",
  "requirements.txt",
  "setup.py",
  "composer.json",
  "Gemfile",
];

const ARTIFACT_DIRS = ["target", "node_modules", ".venv", "venv"];

async function exists(path: string) {
  try {
    await access(path, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function isRealDirectory(path: string) {
  try {
    const info = await lstat(path);
    return info.isDirectory() && !info.isSymbolicLink();
  } catch {
    return false;
  }
}

export async function discoverTempDirs(root = "/tmp", now = Date.now()): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const found: Array<{ path: string; mtime: number }> = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const path = join(root, entry.name);
    let info;
    try {
      info = await lstat(path);
    } catch {
      continue;
    }
    if (!info.isDirectory() || info.isSymbolicLink()) continue;
    if (now - info.mtimeMs < TEMP_AGE_MS) continue;
    const markers = await Promise.all(PROJECT_MARKERS.map(name => exists(join(path, name))));
    if (!markers.some(Boolean)) continue;
    const artifacts = await Promise.all(ARTIFACT_DIRS.map(name => isRealDirectory(join(path, name))));
    if (!artifacts.some(Boolean)) continue;
    found.push({ path, mtime: info.mtimeMs });
  }
  return found.sort((a, b) => a.mtime - b.mtime).map(item => item.path);
}

/** Linux process guard for temp/workspace directories: a cwd or command line reference blocks cleanup. */
export async function pathInUse(path: string): Promise<boolean> {
  if (process.platform !== "linux") return false;
  let pids: string[];
  try {
    pids = await readdir("/proc");
  } catch {
    return false;
  }
  for (const pid of pids) {
    if (!/^\d+$/.test(pid)) continue;
    try {
      const cwd = await readlink(`/proc/${pid}/cwd`);
      if (cwd === path || cwd.startsWith(`${path}/`)) return true;
    } catch {}
    try {
      const cmdline = await readFile(`/proc/${pid}/cmdline`, "utf8");
      if (cmdline.includes(path)) return true;
    } catch {}
  }
  return false;
}
