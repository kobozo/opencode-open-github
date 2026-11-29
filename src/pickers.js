// Desktop 2.4.2 encodes the server key in mounted-session routes. Draft routes only carry a draft ID.
export function routedServer(path, listed) {
  const match = /^\/server\/([^/]+)\/session\/[^/?#]+/.exec(path)
  if (!match) return undefined
  return listed.find(id => {
    const bytes = new TextEncoder().encode(id)
    const encoded = btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(""))
    return encoded.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") === match[1]
  })
}

export function suggestedServer({ current, route, recent, listed, tabs }) {
  const candidate = current || route || recent
  if (candidate) return listed.includes(candidate) ? candidate : undefined
  const open = new Set(tabs)
  if (open.size === 1 && listed.includes(tabs[0])) return tabs[0]
  // A configured server alone is not evidence that it is the one the user was on.
  return undefined
}

export async function pickDirectory({ initial, list, select, recover, serverName, askName, create, showError }) {
  let path = initial
  let last
  for (;;) {
    let page
    try { page = await list(path) }
    catch (error) {
      if (!path && !last) throw error
      if (!await recover(error)) return
      path = last && last !== path ? last : ""
      last = undefined
      continue
    }
    const options = []
    if (page.writable) options.push(
      { title: "Deze map kiezen", description: page.directory, value: "select" },
      { title: "Nieuwe map…", value: "create" },
    )
    if (page.parent !== page.directory) options.push({ title: "↑ Bovenliggende map", description: page.parent, value: "up" })
    for (const child of page.children) options.push({ title: child.name, value: child.path })
    const choice = await select({ title: `${serverName} — ${page.directory}`, options })
    if (!choice) return
    if (choice === "select") return page.directory
    last = page.directory
    if (choice === "create") {
      const name = await askName(page.directory)
      path = page.directory
      if (name) {
        try { path = (await create(page.directory, name)).directory }
        catch (error) { await showError(error) }
      }
      continue
    }
    path = choice === "up" ? page.parent : choice
  }
}
