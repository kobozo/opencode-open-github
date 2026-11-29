import { Command, Plugin, SettingsPage, Slot } from "@opencode/plugin/gui"
import { createEffect, createResource, createSignal, For } from "solid-js"
import { GitHub } from "./rpc.js"
import { pickDirectory, routedServer, suggestedServer } from "./pickers.js"

const title = "Open vanuit GitHub…"
const sessionTitle = "Nieuwe sessie…"

export default Plugin.define({
  setup(ctx) {
    let busy = false
    const [recent, remember] = createSignal<string>()
    const route = () => routedServer(ctx.router.path(), ctx.servers.list())
    createEffect(() => {
      const observed = ctx.sessions.current()?.server.id ?? route()
      if (observed) remember(observed)
    })
    const suggestion = () => suggestedServer({
      current: ctx.sessions.current()?.server.id, route: route(), recent: recent(),
      listed: ctx.servers.list(), tabs: ctx.sessions.list().map(tab => tab.server.id),
    })
    function rpc(id: string) {
      const server = ctx.servers.get(id)
      if (!server?.connected || !server.compatible) throw new Error("De gekozen server is niet beschikbaar.")
      return server.client.rpc(GitHub)
    }
    function browse(id: string, initial: string) {
      return pickDirectory({
        initial, serverName: ctx.servers.get(id)?.name ?? id,
        list: directory => rpc(id).browse({ directory }),
        askName: directory => ctx.dialogs.prompt({ title: "Nieuwe map…", description: directory, placeholder: "Mapnaam" }),
        create: (directory, name) => rpc(id).createDirectory({ directory, name }),
        showError: error => ctx.dialogs.alert({ title: "Map niet aangemaakt", description: error.message }),
        select: options => ctx.dialogs.select(options),
        recover: error => ctx.dialogs.confirm({
          title: "Servermap niet beschikbaar", description: error.message,
          confirm: "Terug naar een leesbare map", cancel: "Annuleren",
        }),
      })
    }
    async function open(serverID?: string, chooseSource = false) {
      if (busy) return
      busy = true
      try {
        serverID ??= await ctx.dialogs.select({
          title: chooseSource ? "Kies een omgeving" : "Op welke server?",
          current: suggestion(),
          options: ctx.servers.list().map(value => ({ value, title: ctx.servers.get(value)?.name ?? value })),
        })
        if (!serverID) return
        const id = serverID
        remember(id)
        if (chooseSource) {
          const name = ctx.servers.get(id)?.name ?? id
          const source = await ctx.dialogs.select({
            title: `Nieuwe sessie op ${name}`,
            options: [
              { value: "folder", title: "Map openen…", description: `Kies een projectmap op ${name}` },
              { value: "github", title: "GitHub-repo openen…", description: "Open een bestaande clone of kloon via SSH" },
            ],
          })
          if (!source) return
          if (source === "folder") {
            const server = ctx.servers.get(id)
            if (!server?.connected || !server.compatible) {
              await ctx.dialogs.alert({ title: "Omgeving niet beschikbaar", description: name })
              return
            }
            ctx.layout.project(id, `Map openen op ${name}`)
            return
          }
        }
        let repo
        for (;;) {
          try {
            if (!repo) {
              const loading = ctx.toast.show({ variant: "loading", title: "GitHub-repository’s ophalen…", persistent: true })
              let names
              try { ({ names } = await rpc(id).catalog({})) } finally { loading.dismiss() }
              const owner = await ctx.dialogs.select({
                title: "GitHub-eigenaar of organisatie",
                options: [...new Set<string>(names.map(name => name.split("/")[0]))].map(value => ({ value, title: value })),
              })
              if (!owner) return
              repo = await ctx.dialogs.select({
                title: `Repository van ${owner}`,
                options: names.filter(name => name.startsWith(`${owner}/`)).map(value => ({ value, title: value })),
              })
              if (!repo) return
            }
            const { directory: usual } = await rpc(id).root({})
            const directory = usual || await browse(id, "")
            if (!directory) return
            const [message, setMessage] = createSignal("Bestaande clones zoeken…")
            const progress = ctx.dialogs.open(() => <ctx.ui.Dialog title={repo}><p role="status">{message()}</p></ctx.ui.Dialog>)
            let path
            try {
              const { job } = await rpc(id).open({ repo, directory })
              for (;;) {
                const state = await rpc(id).status({ job })
                if (state.stage === "failed") throw new Error(state.message)
                if (state.stage === "done") { path = state.directory; break }
                setMessage(state.message)
                await new Promise(resolve => setTimeout(resolve, 400))
              }
            } finally { progress.close() }
            ctx.layout.draft({ server: id, directory: path, prompt: "" })
            return
          } catch (error) {
            const retry = await ctx.dialogs.confirm({
              title: "Openen mislukt", description: error instanceof Error ? error.message : "Controleer de plugin op de gekozen server.",
              confirm: "Opnieuw proberen", cancel: "Sluiten",
            })
            if (!retry) return
          }
        }
      } finally { busy = false }
    }
    ctx.add(Command, { id: "open", title, keywords: "github clone repository project", run: () => open(ctx.sessions.current()?.server.id) })
    const newSession = () => open(undefined, true)
    ctx.add(Command, {
      id: "new-session", title: sessionTitle, description: "Kies een omgeving en open een map of GitHub-repo.",
      keywords: "new session environment server localhost cloud project folder repository", featured: true, run: newSession,
    })
    ctx.add(Slot, () => {
      const path = ctx.router.path().split("?")[0]
      if (path !== "/" && path !== "/new-session") return
      return {
        at: "window.bottom" as const,
        render: () => <ctx.ui.Button icon="folder" onClick={newSession}>{sessionTitle}</ctx.ui.Button>,
      }
    })
    function Settings() {
      const ui = ctx.ui
      const [manual, setManual] = createSignal<string>()
      const selected = () => manual() ?? suggestion() ?? ""
      function select(id: string) {
        setManual(id)
        if (id) remember(id)
      }
      const [editing, setEditing] = createSignal(false)
      const [root, { refetch }] = createResource(selected, async id => {
        if (!id) return { directory: "" }
        try { return await rpc(id).root({}) }
        catch (error) { return { message: error instanceof Error ? error.message : "Servermap niet beschikbaar." } }
      })
      const current = () => root()?.directory ?? ""
      async function edit() {
        const id = selected()
        if (!id || editing()) return
        setEditing(true)
        try {
          const directory = await browse(id, current())
          if (!directory) return
          await rpc(id).setRoot({ directory })
          await refetch()
        } catch (error) {
          await ctx.dialogs.alert({ title: "Map niet opgeslagen", description: error instanceof Error ? error.message : "Controleer het serverpad." })
        } finally { setEditing(false) }
      }
      return <ui.SettingsLayout title="GitHub-projecten">
        <ui.SettingsSection>
          <ui.SettingsRow title="Server">
            <select aria-label="Server voor GitHub-projecten" disabled={editing()} value={selected()} onChange={e => select(e.currentTarget.value)}>
              <option value="">Kies een server…</option>
              <For each={ctx.servers.list()}>{id => <option value={id}>{ctx.servers.get(id)?.name ?? id}</option>}</For>
            </select>
          </ui.SettingsRow>
          <ui.SettingsRow id="github-root" title="Standaardmap voor nieuwe clones"
            description={!selected() ? "Selecteer eerst een server." : root.loading ? "Laden…" : current() || root()?.message || "Geen standaardmap ingesteld."}>
            <ui.Button disabled={!selected() || root.loading || editing()} onClick={edit}>Bladeren…</ui.Button>
          </ui.SettingsRow>
          <ui.SettingsRow id="github-open" title="GitHub-repository openen" description="Open een bestaande clone of kloon via SSH op de gekozen server.">
            <ui.Button icon="github" disabled={!selected() || editing()} onClick={() => open(selected())}>{title}</ui.Button>
          </ui.SettingsRow>
        </ui.SettingsSection>
      </ui.SettingsLayout>
    }
    ctx.add(SettingsPage, {
      id: "github-projecten", title: "GitHub-projecten", icon: "github",
      entries: [
        { id: "github-root", title: "Standaardmap voor GitHub-projecten", keywords: "projects projectmap clone folder SSH" },
        { id: "github-open", title, keywords: "add project repository toevoegen" },
      ],
      render: () => <Settings />,
    })
    ctx.add(Slot, {
      at: "session.location.menu",
      render: props => <ctx.ui.MenuItem icon="github" label={title} onSelect={() => void open(props.session.server.id)} />,
    })
  },
})
