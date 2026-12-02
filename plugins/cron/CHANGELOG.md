# Changelog

## Unreleased

- One list for shell jobs and native Paseo agent schedules, labelled Command
  and Agent. Create either from the same New button; run-once, pause, resume,
  edit and delete agent schedules from their detail pane.
- Native schedules are managed through the `paseo schedule` CLI. Edits send only
  changed fields so expiry, maximum runs and archive-on-finish survive.
- The failing badge counts both kinds of schedule.
- Absorbed `paseo-secrets` as a second tab on the Cron jobs screen, with no
  second sidebar row.
- Secrets moved from a modal to a full-width tab because the host caps a desktop
  plugin modal at 520px, too narrow for a list beside a detail pane. The tab
  shows entry size and age, and selects the first entry on wide layouts.
- Secrets support gopass fields: the editor adds and removes `key: value` rows,
  writes the `---` prefix, masks values, copies one field at a time, and shows
  unsupported YAML read-only instead of rewriting it.
- Secrets run on `gopass` instead of `pass`. Values are read with `--noparsing`
  so a `key: value` body stays raw, and the plugin creates the gopass mount at
  `~/.local/share/gopass/stores/root` when it is missing.
- The add form trims the name and notes, stores the value exactly as entered,
  can reveal it before saving, and offers Save and add another so several
  entries go in one pass.
- The create/edit form uses generic titles and field labels for both kinds.
  Agent provider and model are chosen from discovered options, with a text
  fallback for custom values or failed discovery.
- Requires Paseo 0.15 or newer.

## 0.1.0

Fork of `@gpambrozio/paseo-launchd-jobs` 0.6.0, rebuilt around the daemon as the
scheduler:

- Jobs are timers in the plugin's daemon process (croner), not LaunchAgents.
  Works on macOS, Linux and Windows; nothing is installed into the OS.
- Commands run through the login shell with the daemon's environment, and `cwd`
  expands a leading `~/`.
- Live pid, precise duration, overlap skip with a log line, and "Run now" that
  returns the job as soon as the run is spawned, so the pane shows it running.
- Per-job IANA time zone; without one the daemon's zone applies.
- Stop a running job: SIGTERM to its process group, recorded as a non-zero run.
- Clear log: empties a job's log without touching its run history.
- Follow re-reads the log tail instead of borrowing a workspace terminal for
  `tail -f`: one less moving part, no workspace required, nothing left running.
- Cron's day-of-month / day-of-week **or** semantics; no cartesian-product entry
  cap.
- Job store, logs and history in `$PASEO_HOME/plugin-data/paseo-cron/`.
- Removed: plists, `launchctl`/`plutil` calls, launchd status parsing, legacy
  data migration, the macOS-only screen state.
