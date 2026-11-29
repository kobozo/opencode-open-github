# Open vanuit GitHub

Open a GitHub repository on a selected OpenCode server from the Desktop command palette or the session location menu. The plugin reuses an existing checkout when it finds one and otherwise clones over SSH.

## Install

Use OpenCode Desktop and a compatible OpenCode server (plugin API 2.4.2). On each machine that loads the plugin, install Git and Node.js 22.12+ with npm, then run:

```sh
git clone https://github.com/kobozo/opencode-open-github.git
cd opencode-open-github
npm ci
pwd
```

Add the absolute directory printed by `pwd` to the `plugins` array in your OpenCode config (`~/.config/opencode/opencode.json` by default), preserving other entries. For example:

```json
{
  "plugins": ["/absolute/path/to/opencode-open-github"]
}
```

On each server, install GitHub CLI and sign in with `gh auth login`. Check `gh auth status` and configure SSH access to `git@github.com`, including verifying GitHub's host key; the plugin clones non-interactively. The Desktop bundle is included.

In Desktop, open **Settings > GitHub-projecten**, select the server and set an existing writable project directory. Choose **Open vanuit GitHub...** and select an owner and repository.
