/// <reference types="node" />
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { access, lstat, realpath, readdir, rm, statfs } from "node:fs/promises";
import { constants } from "node:fs";
import { join, delimiter } from "node:path";
import { catalog, type Adapter } from "./catalog";
import type { Entry } from "../shared/contracts";
import { blockingProcesses } from "./activity";
import { discoverTempDirs, pathInUse } from "./temp";
const exec = promisify(execFile);

const WORKSPACE_ARTIFACTS = [
  ["target", "rust-target", "Rust target output", "Build", "Rebuildable Cargo build output; release and debug artifacts are recreated by cargo."],
  ["node_modules", "node-modules", "Node dependencies", "Build", "Installed Node dependencies; reinstall with the project package manager."],
  [".venv", "python-venv", "Python virtual environment", "Build", "Project Python virtual environment; recreate with the project's dependency tool."],
  ["venv", "python-venv", "Python virtual environment", "Build", "Project Python virtual environment; recreate with the project's dependency tool."],
  [".runtime", "project-runtime", "Project runtime data", "Temporary", "Project-local runtime/test data; review contents before removing."],
  [".noop", "project-runtime", "Project test scratch", "Temporary", "Project-local test/scratch data; review contents before removing."],
] as const;
/** Paths that must never be treated as a cache, even if a future catalog entry is wrong. */
const PROTECTED = new Set([
  "/", "/home", "/home/paseo", "/root", "/opt", "/opt/paseo", "/opt/bifrost",
  "/srv", "/var", "/usr", "/etc", "/workspace", "/tmp",
]);
export function assertSafeCachePath(path: string) {
  const p = path.replace(/\/+$/, "") || "/";
  if (PROTECTED.has(p)) throw new Error(`Refusing protected path: ${p}`);
  if (p.startsWith("/workspace/") && p.split("/").length <= 3) {
    throw new Error(`Refusing a workspace project root: ${p}`);
  }
}
export async function validDirectory(path: string) {
  assertSafeCachePath(path);
  try { return (await lstat(path)).isDirectory() && await realpath(path) === path; } catch { return false; }
}
export async function clearDirectory(path: string) {
  if (!await validDirectory(path)) throw new Error("Cache path missing or contains a symbolic link.");
  for (const name of await readdir(path)) await rm(join(path, name), { recursive: true, force: true });
}

/** Collapse duplicate folder actions and duplicate adapter ids so one folder is offered once. */
export function dedupeAdapters(adapters: Adapter[]): Adapter[] {
  const seenIds = new Set<string>();
  const seenPaths = new Set<string>();
  return adapters.filter(adapter => {
    if (seenIds.has(adapter.id)) return false;
    const paths = (adapter.paths?.length ? adapter.paths : adapter.path ? [adapter.path] : [])
      .map(path => path.replace(/\/+$/, "") || "/");
    if (paths.some(path => seenPaths.has(path))) return false;
    seenIds.add(adapter.id);
    for (const path of paths) seenPaths.add(path);
    return true;
  });
}
export async function removeTempDir(path: string) {
  assertSafeCachePath(path);
  if (!path.startsWith("/tmp/") || path.slice(5).includes("/")) {
    throw new Error("Refusing non-temp path.");
  }
  if (!await validDirectory(path)) throw new Error("Temp path missing or contains a symbolic link.");
  await rm(path, { recursive: true, force: true });
}
async function diskInfo() {
  try {
    const s = await statfs("/");
    const total = s.blocks * s.bsize;
    const free = s.bavail * s.bsize;
    return { total, free, used: total - free };
  } catch {
    return { total: 0, free: 0, used: 0 };
  }
}
function parseDu(stdout: string) {
  return stdout.split("\n").flatMap(line => {
    const match = line.match(/^(\d+)\s+(.+)$/);
    if (!match || match[2] === "/workspace") return [];
    return [{ path: match[2], bytes: Number(match[1]) * 1024 }];
  }).filter(item => Number.isFinite(item.bytes)).sort((a, b) => b.bytes - a.bytes).slice(0, 8);
}
async function workspaceSpace() {
  let stdout = "";
  try {
    ({ stdout } = await exec("du", ["-kd1", "/workspace"], { timeout: 4000, killSignal: "SIGKILL", maxBuffer: 1024 * 1024 }));
  } catch (error) {
    // du exits non-zero if one child is unreadable; keep the rows it did print.
    stdout = String((error as { stdout?: string })?.stdout ?? "");
  }
  return parseDu(stdout);
}
async function commandExists(name: string) {
  for (const dir of (process.env.PATH ?? "").split(delimiter).filter(Boolean)) {
    try { await access(join(dir, name), constants.X_OK); return true; } catch {}
  }
  return false;
}
let snapshot: { token: string; at: number; adapters: Adapter[] } | undefined;
let busy = false;
let scanning: Promise<Awaited<ReturnType<typeof scanHost>>> | undefined;
/** Last measured size per path, so a scan that hits its deadline still shows a
 * useful number instead of dropping to "Unmeasured". Cleared when a cache is
 * emptied or its path disappears. */
const sizeCache = new Map<string, number>();
export async function inspect() {
  if (busy) throw new Error("Cleanup is running. Scan after it finishes.");
  if (scanning) return scanning;
  scanning = scanHost().finally(() => { scanning = undefined; });
  return scanning;
}
async function scanHost() {
  const deadline = Date.now() + 18000;
  const budget = (maximum: number) => Math.max(1, Math.min(maximum, deadline - Date.now()));
  const adapters = catalog();
  // Immediate workspace roots only. Never traverse installed environments.
  try {
    for (const d of (await readdir("/workspace", { withFileTypes: true })).slice(0, 24)) {
      if (Date.now() >= deadline) break;
      if (!d.isDirectory()) continue;
      const root = join("/workspace", d.name);
      adapters.push({ id: `rust:${d.name}`, name: `${d.name} · Rust incremental`, layer: "Build", description: "Rebuildable debug incremental objects; release binaries are preserved.", path: join(root, "target/debug/incremental") });
      for (const [dir, kind, label, layer, description] of WORKSPACE_ARTIFACTS) {
        const path = join(root, dir);
        if (await validDirectory(path)) adapters.push({ id: `ws:${d.name}:${kind}:${dir}`, name: `${d.name} · ${label}`, layer, description, path, optional: true });
      }
      const { stdout } = await exec("find", [root, "-maxdepth", "7", "(", "-name", "node_modules", "-o", "-name", ".venv", "-o", "-name", "venv", "-o", "-name", ".git", "-o", "-name", "target", "-o", "-name", ".runtime", ")", "-prune", "-o", "-type", "d", "-name", "__pycache__", "-print0", "-prune"], { timeout: budget(1500), killSignal: "SIGKILL", maxBuffer: 1024 * 1024 }).catch(() => ({ stdout: "" }));
      const pycachePaths = stdout.split("\0").filter(Boolean);
      if (pycachePaths.length) {
        adapters.push({
          id: `py:${d.name}`,
          name: `${d.name} · Python bytecode`,
          layer: "Build",
          description: `${pycachePaths.length} __pycache__ ${pycachePaths.length === 1 ? "folder" : "folders"} in this project; regenerated on the next build.`,
          path: root,
          paths: pycachePaths,
        });
      }
    }
  } catch {}
  // Old project-shaped copies left in the daemon's /tmp. Optional and guarded by age, markers and process checks.
  try {
    for (const path of (await discoverTempDirs("/tmp")).slice(0, 40)) {
      const name = path.slice("/tmp/".length);
      adapters.push({ id: `tmp:${name}`, name: `${name} · temp project`, layer: "Temporary", description: "Temporary project copy with build/dependency artifacts, untouched for 7+ days. Check it is not in use before deleting.", path, optional: true, removeRoot: true });
    }
  } catch {}
  const uniqueAdapters = dedupeAdapters(adapters);
  const adapterById = new Map(uniqueAdapters.map(adapter => [adapter.id, adapter]));
  const entries: Entry[] = [];
  for (const a of uniqueAdapters) {
    let available = !a.platforms || a.platforms.includes(process.platform);
    let reason = available ? "Ready" : "Unsupported operating system";
    if (available && a.command && !await commandExists(a.command)) { available = false; reason = `${a.command} not installed`; }
    if (available && a.path && !a.paths && !await validDirectory(a.path)) { available = false; reason = "Cache absent or linked path"; }
    if (available && a.root && process.getuid?.() !== 0) { available = false; reason = "Needs host root; no automatic sudo"; }
    if (available && a.command === "docker") {
      try { await exec("docker", ["info", "--format", "{{.ServerVersion}}"], { timeout: budget(1500), killSignal: "SIGKILL" }); } catch { available = false; reason = "Docker daemon unavailable or access denied"; }
    }
    let bytes: number | null = null;
    if (available && a.path) reason = "Size pending";
    entries.push({ id: a.id, name: a.name, layer: a.layer, description: a.description, available, reason: a.inspect && available ? "Inspection only" : reason, optional: !!a.optional, bytes, path: a.path ?? null, cleanable: available && !a.inspect });
  }
  const pending = entries.filter(e => e.available && e.path);
  let next = 0;
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (next < pending.length) {
      const entry = pending[next++];
      entry.reason = "Size unavailable (scan budget)";
      if (Date.now() >= deadline) continue;
      const adapter = adapterById.get(entry.id);
      try {
        let bytes = 0;
        let complete = true;
        if (adapter?.paths?.length) {
          // One du call per project instead of one per __pycache__ folder keeps scans fast.
          const chunkSize = 80;
          for (let i = 0; i < adapter.paths.length; i += chunkSize) {
            if (Date.now() >= deadline) { complete = false; break; }
            const chunk = adapter.paths.slice(i, i + chunkSize);
            try {
              const { stdout } = await exec("du", ["-sk", ...chunk], { timeout: budget(5000), killSignal: "SIGKILL", maxBuffer: 1024 * 1024 });
              for (const line of stdout.split("\n")) {
                const match = line.match(/^(\d+)\s+/);
                if (match) bytes += Number(match[1]) * 1024;
              }
            } catch (error) {
              complete = false;
              const stdout = String((error as { stdout?: string })?.stdout ?? "");
              for (const line of stdout.split("\n")) {
                const match = line.match(/^(\d+)\s+/);
                if (match) bytes += Number(match[1]) * 1024;
              }
              break;
            }
          }
        } else {
          const { stdout } = await exec("du", ["-sk", entry.path!], { timeout: budget(5000), killSignal: "SIGKILL", maxBuffer: 65536 });
          const parsed = Number(stdout.trim().split(/\s+/)[0]) * 1024;
          if (!Number.isFinite(parsed) || parsed < 0) complete = false; else bytes = parsed;
        }
        if (complete && Number.isFinite(bytes) && bytes >= 0) { entry.bytes = bytes; entry.reason = entry.cleanable ? "Ready" : "Inspection only"; sizeCache.set(entry.path!, bytes); }
        else throw new Error("Incomplete size scan");
      } catch {
        const known = sizeCache.get(entry.path!);
        if (known !== undefined) { entry.bytes = known; entry.reason = "Last known size (scan budget)"; }
      }
    }
  }));
  snapshot = { token: randomUUID(), at: Date.now(), adapters: uniqueAdapters.filter(a => entries.find(e => e.id === a.id)?.cleanable) };
  const [disk, space] = await Promise.all([diskInfo(), workspaceSpace()]);
  return { token: snapshot.token, platform: process.platform, entries, disk, space };
}
export async function cleanup({ token, ids }: { token: string; ids: string[] }) {
  if (scanning) throw new Error("Scan is running. Wait for its results.");
  if (busy) throw new Error("Another cleanup is running.");
  if (!snapshot || token !== snapshot.token || Date.now() - snapshot.at > 300000) throw new Error("Scan expired. Scan again before cleanup.");
  const adapters = [...new Set(ids)].map(id => { const a = snapshot!.adapters.find(a => a.id === id); if (!a) throw new Error("Unknown or unavailable adapter."); return a; });
  snapshot = undefined;
  busy = true;
  const before = await diskInfo();
  try {
    const results = [];
    for (const a of adapters) {
      try {
        const { stdout } = await exec("ps", ["-eo", "pid=,stat=,comm="], { timeout: 5000 });
        const blockers = blockingProcesses(a.id, stdout);
        if (blockers.length) throw new Error(`Skipped: this cache may be in use by ${blockers.join(", ")}. Stop those processes before retrying this action.`);
        if (a.path && (a.removeRoot || a.id.startsWith("ws:") || a.id.startsWith("tmp:")) && await pathInUse(a.path)) {
          throw new Error("Skipped: this path is referenced by a running process.");
        }
        if (a.paths?.length) {
          const failures = [];
          let cleared = 0;
          for (const path of a.paths) {
            try { await clearDirectory(path); cleared += 1; sizeCache.delete(path); }
            catch (e) { failures.push(e instanceof Error ? e.message : String(e)); }
          }
          if (a.path) sizeCache.delete(a.path);
          if (failures.length) results.push({ id: a.id, ok: false, message: `Cleared ${cleared} of ${a.paths.length} __pycache__ folders. ${failures[0]}` });
          else results.push({ id: a.id, ok: true, message: `Cleared ${cleared} __pycache__ folders. Future builds may regenerate them.` });
          continue;
        }
        if (a.removeRoot) await removeTempDir(a.path!);
        else if (a.path) await clearDirectory(a.path);
        else { const result = await exec(a.command!, a.args!, { timeout: 120000, maxBuffer: 1024 * 1024 }); results.push({ id: a.id, ok: true, message: result.stdout.slice(-2000) || "Native cleanup completed." }); continue; }
        if (a.path) sizeCache.delete(a.path);
        results.push({ id: a.id, ok: true, message: "Cache contents removed. Future builds may regenerate them." });
      } catch (e) { results.push({ id: a.id, ok: false, message: e instanceof Error ? e.message : String(e) }); }
    }
    const after = await diskInfo();
    return { results, reclaimedBytes: Math.max(0, after.free - before.free) };
  } finally { busy = false; }
}
