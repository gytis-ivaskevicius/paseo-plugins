# Paseo history sidebar

One sidebar row that combines workspace history with a new-workspace button.

- Click the **History** row to search archived and recent sessions.
- Click the row to open the full-page **History** view, or **+** to open the full-page **New workspace** view. Both work the same on desktop and mobile.
- Archived entries are the default, with an `ARCHIVED` badge and when they were archived.
- Recent entries show when they were last used.
- Click the **+** on the row to open the **New workspace** list with every project on the selected host.
- To add a brand-new project, use Paseo's built-in new-workspace screen.
- History and the project list default to **All hosts**; the **Host** filter narrows them to one host.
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
