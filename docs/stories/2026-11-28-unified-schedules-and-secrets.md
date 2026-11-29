# Unified scheduling and secrets in the Cron plugin

## Context

Paseo's built-in Schedules row and `paseo-cron` manage the same recurring work through different targets — an agent prompt and a shell command — while secrets occupy a third sidebar row for a store that is touched rarely. One row and one flat list cover both kinds of schedule, with secrets reachable from a button instead of a second tab, so the built-in Schedules row can be hidden.

## Acceptance criteria

- only `paseo-cron` is installed
  - → the sidebar has one "Cron jobs" row from this repository and no "Secrets" row
  - → the screen has no tab bar and no separate Schedules section
  - → one flat list contains both shell jobs and native Paseo schedules

- both kinds are present in the list
  - → each row marks its kind as "Command" or "Agent"
  - → each row shows its name, cadence description, next run, and last result or status
  - → rows are ordered by next run soonest first, with rows that have no next run after them

- "New" is pressed on the screen
  - → the form asks which kind to create: a shell command or an agent prompt
  - → the form uses one generic title and field placeholders for both kinds
  - → choosing "Shell command" exposes the existing name, command, working directory, cron-or-interval, and timezone fields and creates a job exactly as before
  - → choosing "Agent prompt" exposes name, prompt, a provider/model chooser, working directory, and cron-or-interval with timezone, and saving creates a native Paseo schedule visible to `paseo schedule ls`
  - → the chooser offers discovered available providers and their selectable models, keeps a custom value the discovery did not offer, and falls back to text entry when discovery fails
  - → an empty prompt, an empty command, or an invalid cadence is rejected in the form, with no job or schedule created

- a shell job row is selected
  - → the detail pane shows its command, working directory, recent runs, log tail, and the existing Run now / Stop / enable-disable / edit / delete actions

- an agent schedule row is selected
  - → the detail pane shows its prompt, provider/model, working directory, cadence, status, recent runs with their output, and Run once / pause-or-resume / edit / delete actions
  - → "Run once" triggers `paseo schedule run-once` and leaves the cadence and next-run time unchanged
  - → pause or resume changes the status shown on the next refresh and matches `paseo schedule inspect`
  - → edit is prefilled from the schedule, and saving with one field changed leaves the schedule's other fields — including expiry, maximum runs, and archive-on-finish — intact
  - → delete asks for confirmation; after confirmation the row disappears from the screen and from `paseo schedule ls`

- the Secrets button on the Cron screen is pressed
  - → a modal opens over the screen with the entry list, filter, add form, entry detail, reveal, copy, edit, and delete controls currently provided by the Secrets screen
  - → no second sidebar row, screen, or tab is added for secrets
  - → closing the modal returns to the same Cron list and selected row

- a secret entry is opened or written
  - → listing entries does not decrypt their values
  - → Reveal shows the value and Copy puts it on the clipboard
  - → Add and Edit send the value to `pass insert -m -f` on stdin, never in argv
  - → an invalid name or empty value shows an error and writes nothing
  - → Delete asks for confirmation before removing the entry

- `pass` is missing, the store is unreadable, or the Paseo CLI cannot reach the daemon
  - → the affected surface shows an error naming the failed operation, with a retry action
  - → the other surface keeps its last loaded data and remains usable

- a schedule's most recent run failed
  - → the "Cron jobs" sidebar row shows the same failing badge it already shows for a failed shell job
  - → a failed shell job the user has acknowledged stays out of the count, as it does today

- the plugin has been running with the screen closed
  - → both kinds refresh on the existing poll, and a new or deleted native schedule appears or disappears without reopening the screen

- the standalone secrets plugin has been removed from the repository
  - → `paseo-cron` alone provides the secrets UI, and its agent skill is still shipped under the cron plugin
  - → the README, product feature list, and install instructions no longer direct anyone to install `paseo-secrets`
  - → existing `pass` entries, shell jobs, and native schedules keep their data and IDs

## Out of scope

- Secret templating in commands, such as `{{secret:path}}`; values are not interpolated into shell jobs in this story.
- Heartbeats and schedules targeting an existing agent; the CLI's `schedule ls` lists only new-agent schedules.
- Hiding Paseo's built-in Schedules sidebar row, which is an app-side setting.
- Migrating, renaming, importing, or generating secrets; renaming, importing, or duplicating shell jobs or native schedules.
- Provider credential management, model catalogues, and per-run workspace retention settings beyond preserving existing values on edit.
- Changing the shell-job scheduler or its store format.

## Contracts

- `plugins/cron/shared/jobs.ts` keeps the existing `jobs.*` RPC contracts and `Job` shape.
- New RPCs in `plugins/cron/shared/` follow `defineRpc`: `schedules.list` returns the new-agent schedules as summary rows; `schedules.inspect`, `schedules.create`, `schedules.update`, `schedules.pause`, `schedules.resume`, `schedules.runOnce`, and `schedules.delete` carry the fields shown in the detail and create forms. Client and daemon both validate their side.
- The `secrets.list`, `secrets.get`, `secrets.set`, and `secrets.remove` contracts move unchanged from `plugins/secrets/shared/secrets.ts` into the cron plugin.
- Daemon-side schedule operations go through `paseo schedule <ls|inspect|create|update|pause|resume|run-once|delete> --json`. The CLI prints `{ "error": { "code", "message" } }` and exits non-zero on failure; the RPC error message shown in the screen comes from that payload.
- The secret store remains the operator's `pass` store: `PASSWORD_STORE_DIR` and `PASS_BIN` select it, and values are written on stdin to `pass insert -m -f`.

## Starting points

- `plugins/cron/client/jobs.tsx` — the one screen: list, detail, create form, and the surface to add the Secrets button.
- `plugins/cron/client/sidebar-item.tsx` and `plugins/cron/client/failure-alert.ts` — the sidebar row and failing count.
- `plugins/secrets/client/secrets.tsx`, `plugins/secrets/server/secrets.ts`, `plugins/secrets/shared/secrets.ts`, `plugins/secrets/skills/paseo-secrets/SKILL.md` — the UI, RPCs, and skill to move into the cron plugin.
- `plugins/cron/server/jobs.ts` and `plugins/cron/shared/jobs.ts` — the handler and contract patterns for the new schedule RPCs.
- `plugins/cron/server/jobs.test.ts` and `plugins/cron/client/screen.test.ts` — existing tests to extend.

## Notes

- Paseo 0.15's plugin SDK has no schedule API: `PaseoApi` exposes hosts, terminals, workspaces, projects, agents, providers, and config, while `DaemonClient.schedule*` is not handed to plugins. The CLI is the available boundary; the installed `paseo` 0.16.2 help and `~/.paseo/schedules/*.json` are the authoritative field references.
- `paseo schedule ls --json` filters to `new-agent` targets, so heartbeats never enter this list. Recreating that filter in the plugin would silently show schedules the built-in view hides.
- The installed `paseo schedule create --help` and `update --help` expose no archive-on-finish flag, so an edit must send only the fields the user changed; a full rewrite would drop settings the form cannot express.
- `--every` accepts duration strings such as `30s`, `15m`, and `1h` and stores a cron cadence; the plugin's interval form must map its existing units to those strings rather than inventing a second interval type.
- The secrets UI already uses a plugin `Modal` and react-query; reuse it as a modal inside the Cron screen. The plugin SDK offers `openPopover` on sidebar items, not on screen props, so a modal in the screen is the way to keep one screen and no second tab.
- Cron's client must keep using async function expressions, not async arrows: Hermes evaluates async arrows to `undefined` when the app evaluates the bundle.
- Check cron's `requirements.paseo` against the APIs the moved secrets UI uses: the secrets plugin declares `>=0.15.0`, cron declares `>=0.11.0`, and both pin `@getpaseo/plugin` 0.15.0.
- Nothing is migrated: shell jobs stay in `paseo-cron`'s data directory, secrets stay in `pass`, and native schedules stay in `$PASEO_HOME/schedules/`. The deleted plugin's identity is irrelevant to all three.
