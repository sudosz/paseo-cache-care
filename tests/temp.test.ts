import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, symlink, utimes, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { discoverTempDirs, TEMP_AGE_MS } from "../server/temp";
import { removeTempDir } from "../server/engine";

test("temp discovery only finds old project-shaped directories with real build artifacts", async () => {
  const root = await mkdtemp("/tmp/care-temp-test-");
  try {
    const old = join(root, "old");
    const fresh = join(root, "fresh");
    const noArtifact = join(root, "plain");
    const linkedArtifact = join(root, "linked");
    const outside = join(root, "outside");
    await mkdir(join(old, "target"), { recursive: true });
    await writeFile(join(old, "Cargo.toml"), "[package]\n");
    await mkdir(join(fresh, ".venv"), { recursive: true });
    await writeFile(join(fresh, "pyproject.toml"), "");
    await mkdir(noArtifact, { recursive: true });
    await writeFile(join(noArtifact, "package.json"), "{}");
    await mkdir(linkedArtifact, { recursive: true });
    await writeFile(join(linkedArtifact, "package.json"), "{}");
    await mkdir(outside);
    await symlink(outside, join(linkedArtifact, "node_modules"));
    const oldTime = new Date(Date.now() - TEMP_AGE_MS - 1000);
    for (const dir of [old, noArtifact, linkedArtifact]) await utimes(dir, oldTime, oldTime);
    assert.deepEqual(await discoverTempDirs(root, Date.now()), [old]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("removeTempDir only removes a direct temp directory", async () => {
  const path = await mkdtemp("/tmp/care-remove-test-");
  try {
    await writeFile(join(path, "file"), "x");
    await assert.rejects(removeTempDir("/workspace/foo"));
    await assert.rejects(removeTempDir(join(path, "nested")));
    await removeTempDir(path);
    await assert.rejects(readdir(path));
  } finally {
    await rm(path, { recursive: true, force: true });
  }
});
