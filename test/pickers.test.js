import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, mkdir, realpath, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { pickDirectory, routedServer, suggestedServer } from "../src/pickers.js"
import { browse, createDirectory } from "../src/preferences.js"

test("server suggestion follows host context, keeps the last remote, and does not guess local", () => {
  const local = "sidecar"
  const remote = "https://server.example.org"
  const context = { listed: [local, remote], tabs: [local, remote] }
  const route = `/server/${Buffer.from(remote).toString("base64url")}/session/session123`
  assert.equal(routedServer(route, context.listed), remote)
  assert.equal(routedServer(route, [local]), undefined)
  assert.equal(routedServer("/new-session?draftId=123", context.listed), undefined)
  assert.equal(suggestedServer({ ...context, current: local, route: remote }), local)
  assert.equal(suggestedServer({ ...context, route: remote, recent: local }), remote)
  assert.equal(suggestedServer({ ...context, recent: remote }), remote)
  assert.equal(suggestedServer({ ...context, tabs: [remote, remote] }), remote)
  assert.equal(suggestedServer(context), undefined)
  assert.equal(suggestedServer({ listed: [local], tabs: [] }), undefined)
  assert.equal(suggestedServer({ listed: [local], tabs: [local], recent: remote }), undefined)
})

test("directory picker navigates down, up and selects or cancels without typing", async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "github-browse-")))
  t.after(() => rm(root, { recursive: true, force: true }))
  const child = join(root, "project with spaces")
  await mkdir(child)
  await writeFile(join(root, "not a folder"), "")
  const page = await browse(root)
  assert.deepEqual(page.children, [{ name: "project with spaces", path: child }])
  const choices = [child, "up", child, "select"]
  const calls = []
  const result = await pickDirectory({
    initial: root, serverName: "server.example.org",
    list: async path => { calls.push(path); return browse(path) },
    select: ({ options }) => {
      const value = choices.shift()
      assert.ok(options.some(option => option.value === value))
      return value
    },
  })
  assert.deepEqual(calls, [root, child, root, child])
  assert.equal(result, child)
  assert.equal(await pickDirectory({ initial: root, list: browse, select: () => undefined }), undefined)
  await assert.rejects(browse("relative"))
  const top = await browse("/")
  assert.equal(top.parent, top.directory)
})

test("new folder accepts one component, never overwrites and requires explicit selection", async t => {
  const parent = await realpath(await mkdtemp(join(tmpdir(), "github-create-")))
  t.after(() => rm(parent, { recursive: true, force: true }))
  for (const name of [".", "..", "", " ", "/absolute", "a/b", "a\\b", "C:\\path", "\0"]) {
    await assert.rejects(createDirectory(parent, name))
  }
  await writeFile(join(parent, "keep"), "")
  await assert.rejects(createDirectory(parent, "keep"), /bestaat al/)
  const pair = await Promise.allSettled([createDirectory(parent, "race"), createDirectory(parent, "race")])
  assert.deepEqual(pair.map(result => result.status).sort(), ["fulfilled", "rejected"])

  for (const confirm of [false, true]) {
    const name = `new ${confirm}`
    const decisions = ["create", confirm ? "select" : undefined]
    const listed = []
    const result = await pickDirectory({
      initial: parent, list: path => { listed.push(path); return browse(path) },
      select: () => decisions.shift(), askName: () => name,
      create: async (path, leaf) => ({ directory: await createDirectory(path, leaf) }),
    })
    assert.deepEqual(listed, [parent, join(parent, name)])
    assert.equal(result, confirm ? join(parent, name) : undefined)
  }
})
