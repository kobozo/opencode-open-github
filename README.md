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

## Start a session

Choose **Nieuwe sessie…** on Home, on the new-session screen, or in the command palette. Select the environment first, then choose **Map openen…** for Desktop's project folder picker or **GitHub-repo openen…** to select an owner and repository. Both choices use the environment you selected.

## Choose a server and project folder

From a session's location menu, **Open vanuit GitHub…** uses that session's server. The command palette also uses the active session when available; otherwise it asks which server to use. In **Settings > GitHub-projecten**, check the suggested server or select one explicitly. With no clear server context, the selection stays empty.

Select **Bladeren…** to browse folders on the selected server. Open a subfolder or use **↑ Bovenliggende map** to go up. Select **Deze map kiezen** in an existing writable folder to save it as that server's default for new clones. To create a subfolder, select **Nieuwe map…** in a writable folder and enter a single folder name. The browser opens the newly created folder. Select **Deze map kiezen** to confirm it; cancelling leaves the default unchanged and keeps the folder on disk.

Choose **Open vanuit GitHub…**, then pick the GitHub owner and repository. If no project folder is saved or detected, the same folder browser opens.
