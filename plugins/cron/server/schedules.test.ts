import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  createScheduleHandler,
  deleteScheduleHandler,
  listSchedulesHandler,
  runScheduleOnceHandler,
  updateScheduleHandler,
} from "./schedules";

const INSPECT = JSON.stringify({
  id: "abc",
  name: "Analyst",
  prompt: "Review",
  cadence: { type: "cron", expression: "0 6 * * 1-5", timezone: "America/New_York" },
  target: { type: "new-agent", config: { provider: "pi", model: "model", cwd: "/work" } },
  status: "active",
  createdAt: "2026-11-01T00:00:00.000Z",
  nextRunAt: "2026-11-30T11:00:00.000Z",
  lastRunAt: null,
  runs: [],
});

let home: string;
let originalPath: string;
let log: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "paseo-cron-schedules-"));
  log = join(home, "cli.log");
  const bin = join(home, "bin");
  mkdirSync(bin);
  const cli = join(bin, "paseo");
  writeFileSync(cli, `#!/bin/sh
printf '%s\\n' "$*" >> "$CLI_LOG"
case "$*" in
  "schedule ls --json") echo '[]' ;;
  "schedule inspect bad --json") echo '{"error":{"userMessage":"Schedule not found: bad"}}' >&2; exit 1 ;;
  "schedule inspect "*) echo "$INSPECT_JSON" ;;
  "schedule create "*) echo '{"id":"abc"}' ;;
  "schedule delete "*) echo '{}' ;;
  "schedule run-once "*) echo '{}' ;;
  *) echo '{}' ;;
esac
`);
  chmodSync(cli, 0o755);
  originalPath = process.env.PATH ?? "";
  process.env.PATH = `${bin}:${originalPath}`;
  process.env.CLI_LOG = log;
  process.env.INSPECT_JSON = INSPECT;
});

afterEach(() => {
  process.env.PATH = originalPath;
  delete process.env.CLI_LOG;
  delete process.env.INSPECT_JSON;
  rmSync(home, { recursive: true, force: true });
});

function calls(): string[] {
  return readFileSync(log, "utf8").trim().split("\n").filter((line) => line !== "");
}

describe("native schedules through the paseo CLI", () => {
  it("lists schedules from the CLI", async () => {
    expect(await listSchedulesHandler()).toEqual({ schedules: [] });
    expect(calls()).toEqual(["schedule ls --json"]);
  });

  it("creates an agent schedule with a duration cadence", async () => {
    const schedule = await createScheduleHandler({
      name: "Nightly",
      prompt: "Review",
      cwd: "/work",
      provider: "pi/model",
      schedule: { type: "interval", seconds: 3600 },
      timezone: "",
    });
    expect(schedule.id).toBe("abc");
    expect(calls()).toEqual([
      "schedule create Review --name Nightly --cwd /work --provider pi/model --every 1h --json",
      "schedule inspect abc --json",
    ]);
  });

  it("leaves untouched fields out of an update", async () => {
    await updateScheduleHandler({
      id: "abc",
      spec: {
        name: "Analyst",
        prompt: "Review",
        cwd: "/work",
        provider: "pi/model",
        schedule: { type: "cron", expression: "0 6 * * 1-5" },
        timezone: "America/New_York",
      },
    });
    expect(calls()).toEqual(["schedule inspect abc --json"]);
  });

  it("sends only the changed field when a schedule is renamed", async () => {
    await updateScheduleHandler({
      id: "abc",
      spec: {
        name: "Renamed",
        prompt: "Review",
        cwd: "/work",
        provider: "pi/model",
        schedule: { type: "cron", expression: "0 6 * * 1-5" },
        timezone: "America/New_York",
      },
    });
    expect(calls()).toEqual([
      "schedule inspect abc --json",
      "schedule update abc --name Renamed --json",
      "schedule inspect abc --json",
    ]);
  });

  it("deletes a schedule", async () => {
    expect(await deleteScheduleHandler({ id: "abc" })).toEqual({});
    expect(calls()).toEqual(["schedule delete abc --json"]);
  });

  it("reports the CLI's user-facing error", async () => {
    await expect(runScheduleOnceHandler({ id: "bad" })).rejects.toThrow("Schedule not found: bad");
  });
});
