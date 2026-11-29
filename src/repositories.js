import { execFile, spawn } from "node:child_process"
import { promisify } from "node:util"
import { lstat, mkdir, readdir, realpath, stat } from "node:fs/promises"
import { basename, dirname, join } from "node:path"

const exec = promisify(execFile)
const git = process.platform === "darwin" ? "/usr/bin/git" : "git"
const env = { ...process.env, GH_PROMPT_DISABLED: "1", GIT_TERMINAL_PROMPT: "0" }
if (process.platform === "darwin") env.PATH = `/usr/bin:/opt/homebrew/bin:/usr/local/bin:${env.PATH}`

export function validRepository(value) {
  return typeof value === "string" && /^[a-z\d][\w-]*\/[\w.-]+$/i.test(value) &&
    ![".", "..", ".git"].includes(value.split("/")[1].toLowerCase())
}

export function githubRemote(value) {
  const match = /^(?:git@github\.com:|ssh:\/\/git@github\.com(?::22)?\/|https:\/\/(?:[^/@\s]+@)?github\.com(?::443)?\/)([^?#\s]+?)\/?$/i.exec(value)
  const repo = match?.[1].replace(/\.git$/i, "")
  return validRepository(repo) ? repo.toLowerCase() : undefined
}

export async function repositories() {
  try {
    const { stdout } = await exec("gh", ["api", "--hostname", "github.com", "--paginate",
      "user/repos?affiliation=owner,collaborator,organization_member&per_page=100", "--jq", ".[].full_name"],
    { env, maxBuffer: 16 * 1024 * 1024 })
    return [...new Set(stdout.split("\n").filter(validRepository))].sort()
  } catch {
    throw new Error("GitHub-lijst ophalen mislukt. Controleer gh auth status op de gekozen server.")
  }
}

const ignore = new Set([
  ".git", ".hg", ".svn", ".cache", ".npm", ".pnpm-store", ".yarn", ".gradle", ".m2", ".cargo",
  ".venv", "venv", "__pycache__", ".next", ".nuxt", ".turbo", ".terraform", ".build",
  "node_modules", "bower_components", "vendor", "Pods", "DerivedData", "target", "dist", "build",
])
const homeIgnore = new Set([
  "Library", "Applications", "Movies", "Music", "Pictures", "Downloads", "Dropbox", "Google Drive",
  ".local", ".config", ".opencode", ".claude", ".codex", ".cursor", ".cursor-server",
  ".bun", ".docker", ".vscode-server", ".rustup", ".nvm", ".ssh", ".gnupg", ".Trash",
])

async function checkout(path) {
  try {
    const { stdout } = await exec(git, ["-C", path, "config", "--local", "--get-regexp", "^remote\\..*\\.url$"], { env })
    const repos = stdout.trimEnd().split("\n").map(line => githubRemote(line.slice(line.indexOf(" ") + 1))).filter(Boolean)
    if (repos.length) return { path, repos }
  } catch (error) {
    // A leftover .git file may point at a removed worktree.
    if (error.code !== 1 && !(error.code === 128 && /not a git repository|--local can only be used inside a git repository/i.test(error.stderr))) {
      throw new Error(`Git-remotes onleesbaar in ${path}`)
    }
  }
}

export async function clones(root, { home, maxDepth = Infinity, skipRoots = new Set() } = {}) {
  const results = []
  const queue = [{ path: root, depth: 0 }]
  for (let i = 0; i < queue.length;) {
    const batch = queue.slice(i, i + 16)
    i += batch.length
    await Promise.all(batch.map(async ({ path, depth }) => {
      if (depth === maxDepth) {
        const marker = await lstat(join(path, ".git")).catch(error => {
          if (!["ENOENT", "ENOTDIR", "EACCES", "EPERM"].includes(error.code)) throw error
        })
        if (marker?.isDirectory() || marker?.isFile()) {
          const item = await checkout(path)
          if (item) results.push(item)
        }
        return
      }
      let entries
      try {
        entries = await readdir(path, { withFileTypes: true })
      } catch (error) {
        if (depth && ["ENOENT", "ENOTDIR", "EACCES", "EPERM"].includes(error.code)) return
        throw error
      }
      const names = new Set(entries.map(entry => entry.name))
      if (names.has("HEAD") && names.has("objects") && names.has("refs")) return
      if (entries.some(entry => entry.name === ".git" && (entry.isDirectory() || entry.isFile()))) {
        const item = await checkout(path)
        if (item) results.push(item)
      }
      for (const entry of entries) {
        if (!entry.isDirectory() || ignore.has(entry.name) || (path === home && homeIgnore.has(entry.name))) continue
        const child = join(path, entry.name)
        if (!skipRoots.has(child)) queue.push({ path: child, depth: depth + 1 })
      }
    }))
  }
  results.sort((a, b) => a.path.split("/").length - b.path.split("/").length || a.path.localeCompare(b.path))
  return results
}

export async function discover(home, preferred) {
  home = await realpath(home)
  if (preferred) preferred = await realpath(preferred)
  const roots = new Set()
  for (const path of [preferred, home, ...["Coding", "Projects", "projects", "src", "Code", "Developer"].map(name => join(home, name))]) {
    if (!path) continue
    try {
      if ((await stat(path)).isDirectory()) roots.add(await realpath(path))
    } catch (error) {
      if (error.code !== "ENOENT") throw error
    }
  }
  const byPath = new Map()
  let bestCount = 0
  let usual
  for (const root of roots) {
    // First identify the usual parent without counting the same nested checkout for home as well.
    const shallowHome = root === home && preferred !== home
    const items = await clones(root, { home, maxDepth: shallowHome ? 1 : Infinity, skipRoots: roots })
    for (const item of items) byPath.set(item.path, item)
    const score = items.filter(item => dirname(item.path) === root).length || Number(items.length > 0)
    if (score > bestCount) {
      bestCount = score
      usual = root
    }
  }
  if (preferred !== home && (usual === home || !usual)) {
    for (const item of await clones(home, { home, skipRoots: roots })) byPath.set(item.path, item)
    if (!usual && byPath.size) usual = home
  }
  return { found: [...byPath.values()], usual }
}

export function existing(found, repo) {
  const matches = found.filter(item => item.repos.includes(repo.toLowerCase()))
  return (matches.find(item => basename(item.path).toLowerCase() === repo.split("/")[1].toLowerCase()) ?? matches[0])?.path
}

export async function reserve(root, repo) {
  if (!validRepository(repo)) throw new Error("Ongeldige repository")
  const [owner, name] = repo.split("/")
  for (let i = 0; ; i++) {
    const leaf = i === 0 ? name : i === 1 ? `${owner}--${name}` : `${owner}--${name}-${i}`
    const target = join(root, leaf)
    try {
      await mkdir(target, { mode: 0o700 })
      return target
    } catch (error) {
      if (error.code !== "EEXIST") throw error
    }
  }
}

export async function clone(target, repo, progress) {
  if (!validRepository(repo) || !(await lstat(target)).isDirectory()) throw new Error("Ongeldig kloondoel")
  await new Promise((resolve, reject) => {
    const child = spawn(git, ["clone", "--progress", "--", `git@github.com:${repo}.git`, target], {
      env: { ...env, GIT_ALLOW_PROTOCOL: "ssh", GIT_SSH_COMMAND: "ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=15" },
      stdio: ["ignore", "ignore", "pipe"],
    })
    let last = ""
    child.stderr.on("data", chunk => {
      for (const match of chunk.toString().matchAll(/(Receiving objects|Resolving deltas|Updating files):\s*(\d+)%/g)) {
        const text = `${match[1]}: ${match[2]}%`
        if (text !== last) progress(text)
        last = text
      }
    })
    child.on("error", () => reject(new Error("Git kan niet starten op deze server.")))
    child.on("close", code => code === 0 ? resolve() : reject(new Error("SSH-clone mislukt. Controleer de GitHub-sleutel, known_hosts, netwerk en vrije ruimte op deze server.")))
  })
}
