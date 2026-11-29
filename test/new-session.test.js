import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { runInNewContext } from "node:vm"

// Exercise the installed bundle's setup and command handlers with the SDK window boundary stubbed.
function windowFor(answers) {
  const contributions = []
  const actions = []
  const definition = { define: input => input }
  const exports = {}
  const modules = {
    "@opencode/plugin/gui": { Command: "command", Slot: "slot", SettingsPage: "settings", Plugin: definition },
    "@opencode/plugin/rpc": { Rpc: definition },
    "solid-js/web": { template: () => () => {} },
    "solid-js": {
      createSignal: initial => { let value = initial; return [() => value, next => { value = next }] },
      createEffect: callback => callback(),
    },
  }
  runInNewContext(readFileSync(new URL("../dist/gui-experimental.cjs", import.meta.url), "utf8"),
    { exports, require: id => modules[id], URL, TextEncoder, btoa })
  let path = "/new-session?draftId=1"
  const remote = {
    id: "remote", name: "server.example.org", connected: true, compatible: true,
    client: { rpc: () => ({
      catalog: async () => ({ names: ["org/repo"] }),
      root: async () => ({ directory: "/projects" }),
      open: async input => { actions.push(["repo", input.repo]); return { job: "1" } },
      status: async () => ({ stage: "done", directory: "/projects/repo" }),
    }) },
  }
  const prompts = []
  exports.default.setup({
    add: (kind, value) => contributions.push({ kind, value }),
    sessions: { current: () => undefined, list: () => [{ server: remote }] },
    servers: { list: () => ["sidecar", "remote"], get: id => id === "remote" ? remote : { name: "Local" } },
    router: { path: () => path },
    dialogs: {
      select: async options => { prompts.push(options); return answers.shift() },
      open: () => ({ close() {} }),
    },
    toast: { show: () => ({ dismiss() {} }) },
    layout: {
      project: (id, title) => actions.push(["folder", id, title]),
      draft: ({ server, directory }) => actions.push(["draft", server, directory]),
    },
  })
  return {
    actions, prompts, command: contributions.find(({ value }) => value.id === "new-session").value,
    slot: route => { path = route; return contributions.find(({ kind, value }) => kind === "slot" && typeof value === "function").value() },
  }
}

test("new-session launcher appears on Home and drafts; folder opens the host picker on the chosen server", async () => {
  const window = windowFor(["remote", "folder"])
  assert.equal(window.slot("/").at, "window.bottom")
  assert.equal(window.slot("/new-session?draftId=1").at, "window.bottom")
  assert.equal(window.slot("/settings"), undefined)
  await window.command.run()
  assert.equal(window.prompts[0].current, "remote")
  assert.deepEqual(Array.from(window.prompts[0].options, item => item.value), ["sidecar", "remote"])
  assert.deepEqual(window.actions, [["folder", "remote", "Map openen op server.example.org"]])
})

test("GitHub selection opens the draft on the same server; cancel at either picker opens nothing", async () => {
  const window = windowFor(["remote", "github", "org", "org/repo"])
  await window.command.run()
  assert.deepEqual(window.actions, [["repo", "org/repo"], ["draft", "remote", "/projects/repo"]])
  for (const answers of [[], ["remote"]]) {
    const cancelled = windowFor(answers)
    await cancelled.command.run()
    assert.deepEqual(cancelled.actions, [])
  }
})
