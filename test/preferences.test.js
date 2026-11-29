import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, mkdir, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { rootFor, savedRoot, saveRoot } from "../src/preferences.js"
import { reserve } from "../src/repositories.js"

test("server root persists, changes atomically, and determines the new checkout destination", async t => {
  const tmp = await realpath(await mkdtemp(join(tmpdir(), "github-preferences-")))
  t.after(() => rm(tmp, { recursive: true, force: true }))
  const prefs = join(tmp, "server-a", "root")
  const other = join(tmp, "server-b", "root")
  const projects = join(tmp, "projects with spaces")
  await mkdir(projects)
  assert.equal(await rootFor(prefs, tmp), tmp)
  assert.equal(await saveRoot(prefs, projects), projects)
  assert.equal(await savedRoot(prefs), projects)
  assert.equal(await savedRoot(other), "")
  assert.equal(await reserve(await rootFor(prefs, tmp), "example/demo"), join(projects, "demo"))
  const file = join(tmp, "file")
  await writeFile(file, "keep")
  for (const invalid of ["relative", join(tmp, "missing"), file]) {
    await assert.rejects(saveRoot(prefs, invalid))
    assert.equal(await savedRoot(prefs), projects)
  }
})
