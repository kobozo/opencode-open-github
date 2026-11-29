import test from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtemp, mkdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { discover, existing, githubRemote, reserve, validRepository } from "../src/repositories.js"

async function fixture(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "open-from-github-test-")))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}

test("SSH and HTTPS fetch URLs normalize to the same GitHub repository", () => {
  for (const url of ["git@github.com:Org/Repo.git", "ssh://git@github.com:22/ORG/repo.git",
    "https://github.com/Org/Repo/", "https://example@github.com/ORG/Repo.git"]) {
    assert.equal(githubRemote(url), "org/repo")
  }
  for (const url of ["https://github.com.example.org/org/repo", "git@elsewhere:org/repo", "../org/repo"]) {
    assert.equal(githubRemote(url), undefined)
  }
})

test("chosen home and customary project roots find nested dirty SSH checkouts by remote", async t => {
  const root = await fixture(t)
  const projects = join(root, "Projects")
  const path = join(projects, "clients", "team", "renamed")
  await mkdir(path, { recursive: true })
  const git = (...args) => execFileSync("/usr/bin/git", ["-C", path, ...args])
  git("init", "-q")
  git("remote", "add", "upstream", "git@github.com:example/Original.git")
  await writeFile(join(path, "work"), "staged")
  git("add", "work")
  await writeFile(join(path, "work"), "working")
  const index = await readFile(join(path, ".git/index"))
  const other = join(root, "another", "deep", "checkout")
  await mkdir(other, { recursive: true })
  execFileSync("/usr/bin/git", ["init", "-q", other])
  execFileSync("/usr/bin/git", ["-C", other, "remote", "add", "origin", "git@github.com:example/other.git"])
  await symlink(root, join(path, "loop"))
  for (const parent of [join(projects, ".cache"), join(projects, "node_modules"), join(path, ".git", "objects")]) {
    const ignored = join(parent, "decoy")
    await mkdir(ignored, { recursive: true })
    execFileSync("/usr/bin/git", ["init", "-q", ignored])
    execFileSync("/usr/bin/git", ["-C", ignored, "remote", "add", "origin", "git@github.com:example/decoy.git"])
  }
  for (const choice of [undefined, projects, root]) {
    const { found, usual } = await discover(root, choice)
    if (!choice) assert.equal(usual, projects)
    assert.equal(existing(found, "Example/Original"), path)
    assert.equal(existing(found, "Example/decoy"), undefined)
    if (choice === root) assert.equal(existing(found, "example/other"), other)
  }
  assert.deepEqual(await readFile(join(path, ".git/index")), index)
  assert.equal(await readFile(join(path, "work"), "utf8"), "working")
})

test("name conflicts, including a dangling symlink, are reserved without overwrite", async t => {
  const root = await fixture(t)
  await writeFile(join(root, "repo"), "keep")
  await symlink(join(root, "missing"), join(root, "org--repo"))
  const paths = await Promise.all([reserve(root, "org/repo"), reserve(root, "org/repo")])
  assert.deepEqual(paths.sort(), [join(root, "org--repo-2"), join(root, "org--repo-3")])
  assert.equal(await readFile(join(root, "repo"), "utf8"), "keep")
  for (const repo of ["org/..", "org/.git", "-C/repo", "org/../../else", "org/repo;cmd"]) {
    assert.equal(validRepository(repo), false)
    await assert.rejects(reserve(root, repo))
  }
})
