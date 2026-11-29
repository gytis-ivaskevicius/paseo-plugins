# Paseo history sidebar

One sidebar row that combines workspace history with a new-workspace button.

- Click the **History** row to search archived and recent sessions.
- Archived entries are the default, with an `ARCHIVED` badge and when they were archived.
- Recent entries show when they were last used.
- Click the **+** on the row to pick a project and start a new workspace.
- Choose **+ New project or folder…** in that list to clone a repo or add a directory that is not a project yet.
- If more than one host is connected, a **Host** filter switches history and the project list between hosts or **All hosts**.
- Clicking an archived entry opens the archived workspace, where Paseo's own **Restore** action is available.

## Install

```sh
paseo plugin add git:gytis-ivaskevicius/paseo-plugins:plugins/history
```

For local development:

```sh
paseo plugin add ./plugins/history
```

After installing, **fully quit and reopen** the Paseo client (or hard-refresh the browser tab). The client loads plugin bundles at startup.

## Replace the two built-in rows

Open **Settings → Sidebar** and, in the **Header** list:

1. Turn off the built-in **New workspace** row.
2. Turn off the built-in **History** row.
3. Keep **History & new workspace** on.

You now have one row with both actions.
