import { randomUUID } from "node:crypto"
import { constants } from "node:fs"
import { access, link, mkdir, readFile, realpath, rename, stat, unlink, writeFile } from "node:fs/promises"
import { dirname, isAbsolute } from "node:path"

export async function savedRoot(file) {
  try {
    return await readFile(file, "utf8")
  } catch (error) {
    if (error.code === "ENOENT") return ""
    throw error
  }
}

async function validated(directory) {
  if (!isAbsolute(directory)) throw new Error("Geef een absoluut serverpad op.")
  try {
    const path = await realpath(directory)
    if ((await stat(path)).isDirectory()) {
      await access(path, constants.R_OK | constants.W_OK | constants.X_OK)
      return path
    }
  } catch { /* Report the same actionable validation error for inaccessible paths. */ }
  throw new Error("Kies een bestaande, leesbare en schrijfbare map op deze server.")
}

export async function saveRoot(file, directory, replace = true) {
  const root = await validated(directory)
  await mkdir(dirname(file), { recursive: true, mode: 0o700 })
  const temporary = `${file}-${randomUUID()}`
  await writeFile(temporary, root, { mode: 0o600, flag: "wx" })
  if (replace) {
    try { await rename(temporary, file) }
    catch (error) { await unlink(temporary); throw error }
  } else {
    try { await link(temporary, file) }
    catch (error) { if (error.code !== "EEXIST") throw error }
    finally { await unlink(temporary) }
  }
  return savedRoot(file)
}

export async function rootFor(file, suggested) {
  const saved = await savedRoot(file)
  return saved ? validated(saved) : saveRoot(file, suggested, false)
}
