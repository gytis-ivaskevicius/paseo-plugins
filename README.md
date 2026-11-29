# Paseo plugins

Plugins for [Paseo](https://paseo.sh), each one self-contained under `plugins/`.
One repository, one CI run, one place to scaffold from.

| Plugin | What it adds | Runtime deps |
| --- | --- | --- |
| [`plugins/cron`](plugins/cron) | A **Cron jobs** screen for shell jobs and native agent schedules, with a `pass` secret manager behind a button | `croner` |
| [`plugins/github`](plugins/github) | A **GitHub** worklist of authored pull requests and incoming items | none |
| [`plugins/history`](plugins/history) | A **History & new workspace** row that replaces Paseo's separate history and new-workspace rows | none |
| [`plugins/parent-notify`](plugins/parent-notify) | Sends a CLI-created subagent's reply back to the parent agent that launched it | none |
| [`plugins/recent-agents`](plugins/recent-agents) | A flat **Recent agents** sidebar view, sorted by activity, with pinning | none |

## Install

Each plugin installs from its own folder. The path after the colon is required:

```bash
paseo plugin add git:gytis-ivaskevicius/paseo-plugins:plugins/cron
paseo plugin add git:gytis-ivaskevicius/paseo-plugins:plugins/github
paseo plugin add git:gytis-ivaskevicius/paseo-plugins:plugins/history
paseo plugin add git:gytis-ivaskevicius/paseo-plugins:plugins/parent-notify
paseo plugin add git:gytis-ivaskevicius/paseo-plugins:plugins/recent-agents
```

A Git install runs the `build` command from that plugin's `paseo-plugin.json`, which
installs its runtime dependencies from the committed lock. Plugins with no runtime
dependencies declare no build step.

## Development

Install dependencies inside the plugin folder you are working on; there are no
workspaces, so every plugin keeps its own lockfile and `node_modules`.

The `@getpaseo/*` dev dependencies track the daemon's version. Bump all three
together, regenerate the lockfile, and typecheck: the plugin API gains components
between minor versions, and a stale pin silently hides them.

```bash
cd plugins/cron
npm install
npm run typecheck
npm test
paseo plugin install "$PWD"     # directory install, no build step
paseo plugin reload paseo-cron  # after editing the source
```

`./scripts/check.sh` (or `npm run check`) runs `npm ci` plus typecheck and tests for
every plugin, which is what CI does.

Plugins are trusted, unsandboxed code: backend code runs on the daemon machine, client
code inside the app.

## Layout

```
plugins/cron/      package.json, package-lock.json, paseo-plugin.json, OVERVIEW.md
plugins/github/    same, no runtime dependencies
scripts/check.sh   install + typecheck + test every plugin
.github/workflows  one CI job running scripts/check.sh
```

A plugin's identity comes from `paseo-plugin.json`, not its path, so moving a plugin
between sources keeps its data under `$PASEO_HOME/plugin-data/<id>/`.
