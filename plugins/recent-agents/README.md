# Paseo recent agents

A replacement sidebar view with one flat list instead of status groups.

- Every open workspace (agent) is in the same list. No **Needs input**, **Working**, **Done** sections.
- A running agent sorts first, with a small spinning blue indicator beside its menu button.
- Agents that need input or have failed show a short colored status label.
- Pinned agents sit in their own **Pinned** section above everything else.
- Everything else is ordered by last interaction: newest prompt, status change, or workspace creation.
- The meta line shows the project folder and, when it is not `main` or `master`, the branch.
- If a workspace has no title, the row shows the title of its first chat. If that is missing too, it falls back to the workspace name (often the branch).
- The host name only appears when more than one host is connected.
- Each row has a three-dot menu with **Copy path**, **Copy branch name**, **Rename**, **Pin to top**, and **Archive**. Long-press or right-click opens the same menu; right-click anchors it at the cursor. Pinning and renaming use Paseo's normal workspace fields, so they stay in sync with the built-in sidebar.

## Install

```sh
paseo plugin add git:gytis-ivaskevicius/paseo-plugins:plugins/recent-agents
```

For local development:

```sh
paseo plugin add ./plugins/recent-agents
```

After installing, **fully quit and reopen** the Paseo client (or hard-refresh the browser tab). The client loads plugin bundles at startup.

## Use it

Open **Settings → Sidebar**, then choose **Recent agents** under **Sidebar view**. The standard view is still available there.
