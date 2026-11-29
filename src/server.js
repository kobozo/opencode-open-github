import { Plugin } from "@opencode/plugin"
import { randomUUID } from "node:crypto"
import { rmdir } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { browse, createDirectory, rootFor, savedRoot, saveRoot } from "./preferences.js"
import { GitHub } from "./rpc.js"
import { clone, discover, existing, repositories, reserve, validRepository } from "./repositories.js"

const home = homedir()
const preference = join(process.env.XDG_CONFIG_HOME || join(home, ".config"), "open-from-github", "root")
const active = new Map()
const jobs = new Map()

async function resolveRepository(repo, directory, job) {
  const root = await rootFor(preference, directory)
  const { found } = await discover(home, root)
  const match = existing(found, repo)
  if (match) return match
  const target = await reserve(root, repo)
  job.message = "Klonen…"
  try {
    await clone(target, repo, message => { job.message = message })
  } catch (error) {
    // Remove only an empty directory we reserved; never recursively remove a checkout.
    await rmdir(target).catch(() => {})
    throw error
  }
  return target
}

function start(repo, directory) {
  const key = repo.toLowerCase()
  if (active.has(key)) return active.get(key)
  const id = randomUUID()
  const job = { stage: "working", message: "Bestaande clones zoeken…", directory: "" }
  jobs.set(id, job)
  active.set(key, id)
  resolveRepository(repo, directory, job).then(path => {
    Object.assign(job, { stage: "done", directory: path })
  }, error => {
    Object.assign(job, { stage: "failed", message: error.message })
  }).finally(() => {
    active.delete(key)
    setTimeout(() => jobs.delete(id), 300_000).unref()
  })
  return id
}

export default Plugin.define({
  id: "open-from-github",
  async setup(ctx) {
    await ctx.rpc.register(GitHub, {
      async catalog(_, context) {
        try { return { names: await repositories() } }
        catch (error) { return context.error("failed", error.message, {}) }
      },
      async root() {
        return { directory: (await savedRoot(preference)) || (await discover(home)).usual || "" }
      },
      async setRoot({ directory }, context) {
        try { return { directory: await saveRoot(preference, directory) } }
        catch (error) { return context.error("failed", error.message, {}) }
      },
      async browse({ directory }, context) {
        try { return await browse(directory) }
        catch { return context.error("failed", "Deze servermap bestaat niet of is niet leesbaar.", {}) }
      },
      async createDirectory({ directory, name }, context) {
        try { return { directory: await createDirectory(directory, name) } }
        catch (error) { return context.error("failed", error.message, {}) }
      },
      async open({ repo, directory }, context) {
        if (!validRepository(repo)) return context.error("failed", "Ongeldige repository", {})
        return { job: start(repo, directory) }
      },
      async status({ job }, context) {
        return jobs.get(job) ?? context.error("failed", "Opdracht verlopen. Probeer opnieuw.", {})
      },
    })
  },
})
