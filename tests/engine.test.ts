import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, symlink, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clearDirectory, validDirectory, cleanup, assertSafeCachePath, dedupeAdapters } from "../server/engine";
import { catalog } from "../server/catalog";
test("cleanup refuses linked roots and preserves targets of nested symlinks", async () => {
  const root = await mkdtemp(join(tmpdir(), "care-test-"));
  try {
    const cache = join(root, "cache"), outside = join(root, "outside");
    await mkdir(cache); await mkdir(outside); await writeFile(join(outside, "keep"), "keep");
    await symlink(outside, join(cache, "link")); await symlink(cache, join(root, "alias"));
    assert.equal(await validDirectory(join(root, "alias")), false);
    await assert.rejects(clearDirectory(join(root, "alias")));
    await clearDirectory(cache);
    assert.deepEqual(await readdir(cache), []);
    assert.equal(await readFile(join(outside, "keep"), "utf8"), "keep");
  } finally { await rm(root, { recursive: true, force: true }); }
});
test("cleanup cannot execute without a valid scan", async () => {
  await assert.rejects(cleanup({ token: "forged", ids: ["npm"] }), /Scan expired/);
});
test("protected roots and workspace project roots are never cache paths", () => {
  for (const path of ["/", "/home/paseo", "/opt/paseo", "/workspace", "/workspace/project", "/var"]) {
    assert.throws(() => assertSafeCachePath(path), /Refusing/);
  }
  assert.doesNotThrow(() => assertSafeCachePath("/home/paseo/.npm/_cacache"));
  assert.doesNotThrow(() => assertSafeCachePath("/workspace/project/target/debug/incremental"));
});
test("catalog keeps environment and device actions inspection-only", () => {
  for (const id of ["adb", "pyenv", "gradle"]) assert.equal(catalog().find(a => a.id === id)?.inspect, true);
  assert.ok(catalog().filter(a => a.command === "docker").every(a => !a.args?.includes("--volumes")));
});

test("new cleanup adapters are optional and explicit", () => {
  for (const id of ["playwright", "agent-browser", "copilot", "docker-volumes"]) {
    assert.equal(catalog().find(a => a.id === id)?.optional, true);
  }
  assert.deepEqual(catalog().find(a => a.id === "docker-volumes")?.args, ["volume", "prune", "--force"]);
});

test("scan adapters deduplicate repeated folder paths, path groups and ids", () => {
  const adapters = [
    { id: "rust:app", name: "app · Rust incremental", layer: "Build", description: "", path: "/workspace/app/target/debug/incremental" },
    { id: "ws:app:rust-target:target", name: "app · Rust target output", layer: "Build", description: "", path: "/workspace/app/target", optional: true },
    { id: "dup:target", name: "duplicate target action", layer: "Build", description: "", path: "/workspace/app/target/" },
    { id: "rust:app", name: "duplicate id", layer: "Build", description: "", path: "/workspace/other/target" },
    { id: "py:app", name: "app · Python bytecode", layer: "Build", description: "", path: "/workspace/app", paths: ["/workspace/app/a/__pycache__", "/workspace/app/b/__pycache__"] },
    { id: "py:dup", name: "duplicate pycache group", layer: "Build", description: "", path: "/workspace/app", paths: ["/workspace/app/c/__pycache__", "/workspace/app/a/__pycache__/"] },
    { id: "npm", name: "npm downloads", layer: "Downloads", description: "", path: "/home/paseo/.npm/_cacache" },
    { id: "tmp:copy", name: "copy · temp project", layer: "Temporary", description: "", path: "/tmp/copy", optional: true, removeRoot: true },
  ];
  assert.deepEqual(
    dedupeAdapters(adapters).map(adapter => adapter.id),
    ["rust:app", "ws:app:rust-target:target", "py:app", "npm", "tmp:copy"],
  );
});
