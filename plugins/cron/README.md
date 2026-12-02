# paseo-cron

[![ci](https://github.com/gytis-ivaskevicius/paseo-cron/actions/workflows/ci.yml/badge.svg)](https://github.com/gytis-ivaskevicius/paseo-cron/actions/workflows/ci.yml)

A Paseo plugin with one **Cron jobs** screen for all recurring work: shell
commands held by the daemon, and agent prompts held by Paseo's own scheduler.
One sidebar row with **Jobs** and **Secrets** tabs. The Secrets tab manages
entries in the operator's `gopass` store.

Create either kind with a name, working directory and cron expression or fixed
interval; a shell job needs a command, an agent schedule needs a prompt and
provider. The detail pane shows the next run, recent runs and, for shell jobs,
the log tail.

A fork of [gpambrozio/paseo-plugins' `launchd-jobs`](https://github.com/gpambrozio/paseo-plugins/tree/main/launchd-jobs),
which is a front for launchd on macOS. The screen, the cron parser, the run
history and the failure badge are its work.

## Install

```
paseo plugin add git:gytis-ivaskevicius/paseo-plugins:plugins/cron
```

Installing from Git runs the manifest's `build` step, which installs the
runtime dependencies from the committed lock. For local development,
point at the directory instead — a directory install runs no build step, so run
`npm ci --omit=dev` there first:

```
paseo plugin install /absolute/path/to/paseo-plugins/plugins/cron
paseo plugin reload paseo-cron      # after editing the source
```

Then enable plugins on the daemon if you have not already (Settings → Plugins).
Requires Paseo 0.15 or newer on the daemon and on whatever you view the jobs
on, plus the `paseo` CLI on the daemon's `PATH` for agent schedules.

## What a shell job is

A job is one entry in `$PASEO_HOME/plugin-data/paseo-cron/jobs.json` and one
timer in the daemon's plugin subprocess:

```json
{
  "id": "nightly-backup",
  "name": "Nightly backup",
  "command": "rsync -a ~/Documents /backup",
  "cwd": null,
  "schedule": { "type": "cron", "expression": "30 2 * * *" },
  "enabled": true
}
```

The command runs through your login shell (`$SHELL -lc`, `cmd /c` on Windows),
so it reads the same startup files a terminal would and finds the same `PATH` —
the usual reason a scheduled command works by hand and fails on a timer. `cwd`
may start with `~/`; without one the command starts in your home directory.

## What an agent schedule is

An agent schedule is a Paseo schedule for a new agent: a prompt, provider,
working directory and cadence, stored in `$PASEO_HOME/schedules/` and managed
with `paseo schedule`. It appears in the same list as shell jobs. Heartbeats
and schedules aimed at an existing agent are not shown here.

## Cadences

**Cron expression**, five fields: minute, hour, day of month, month, weekday.
Lists (`1,15`), ranges (`9-17`), steps (`*/15`, `9-17/2`) and three-letter names
(`mon`, `jan`) work. The form shows the schedule in words as you type — "At
09:00 on Mon–Fri". A restricted day of month and weekday are alternatives, as
cron defines them (`0 20 1 * mon` fires on the 1st **or** on Mondays).

**Fixed interval**: every N seconds, minutes or hours, counted from when the job
was enabled.

Schedules are read in the daemon's own time zone unless the job names one: an
IANA zone such as `America/New_York` on the job keeps `0 2 * * *` at 2am local
across daylight saving. The detail pane shows which zone a job is using.

## When it fires, and when it does not

- **Paseo daemon running**: the job runs. Paseo's desktop app or a daemon you
  keep running is the scheduler.
- **Machine asleep at the scheduled time**: one run when it wakes. Croner fires
  a late trigger once and skips the occurrences it missed.
- **Daemon stopped**: the run is missed. Nothing replays it. This is the price
  of not installing anything into the OS — if you need a command to run while
  Paseo is down, it does not belong here.
- **Plugin reloaded**: timers are re-armed from `jobs.json`. A run already in
  progress keeps running, but its history line is lost if the daemon kills the
  plugin process before it exits.
- **Job disabled**: no timer is armed.

A trigger that arrives while the previous run is still going is skipped, with a
line saying so in the log. A job that takes longer than its interval is a job
whose schedule is wrong; stacking copies would hide that.

## Runs and logs

Each run appends `=== <time> start`, the command's combined output, and
`=== <time> exit <code>` to `logs/<id>.log`. Timings go to `runs/<id>.jsonl`.
The screen shows the last twenty runs and the last 64 KB of the log. A log is
rotated once it passes 1 MB, and the history keeps its last two hundred runs.
Everything lives under `$PASEO_HOME/plugin-data/paseo-cron/` and survives a
plugin reinstall.

**Follow** re-reads the log every second while the pane is looking, so a run's
output appears as it is written. It needs no workspace and leaves nothing
running: switching jobs or leaving the screen ends it.

**Clear log** empties the job's log file, and the rotated one with it. The run
history stays: what each run exited with and how long it took is not log data.

**Run now** starts the job immediately without touching its schedule.
**Stop** signals the run in progress (its whole process group), so a command
that hangs or misbehaves does not block its own next run. The job keeps its
schedule; the run is recorded with a non-zero exit and a `killed by SIGTERM`
line in the log.

## When a schedule fails

A shell job or agent schedule whose last run failed shows a red count beside
**Cron jobs** and a crossed-out calendar icon. Tapping the count lists them.
Opening a failing shell job acknowledges it; it comes back if it fails again.
The count is checked about once a minute.

## Secrets

The **Secrets** tab keeps the list and detail side by side at full width instead
of in a narrow modal. It lists, adds, reveals, copies per field, edits and
deletes entries in the operator's `gopass` store. An entry can be a single value
or gopass fields (`---` + `key: value`); the field editor adds and removes rows
without hand-writing YAML, and unsupported YAML is shown read-only. Values are
masked until revealed; writing pipes them to `gopass insert -f` on stdin. There
is no secret templating in job commands.

## Removing

Deleting a job stops its timer and deletes its log and history. Removing the
plugin stops every timer; the store and logs stay in `plugin-data/` so a
reinstall finds them.

## Limitations

- Shell jobs run only while the daemon runs; there is no catch-up for time it
  was stopped. Paseo's own schedules follow Paseo's rules.
- One daemon, one set of schedules. They are per host, like everything else in
  Paseo.
- No seconds-level cron fields; use a fixed interval for sub-minute precision.
- Agent schedule edits send only the fields the form changed, so settings the
  form cannot show — expiry, maximum runs and archive-on-finish — are kept.
