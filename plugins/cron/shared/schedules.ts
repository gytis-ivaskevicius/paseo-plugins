import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

import { ScheduleSpecSchema } from "./jobs";

export const AgentScheduleRunSchema = z.object({
  id: z.string(),
  status: z.enum(["running", "failed", "succeeded"]),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
  output: z.string().nullable(),
  error: z.string().nullable(),
});

export const AgentScheduleSchema = z.object({
  id: z.string(),
  name: z.string(),
  prompt: z.string(),
  cadence: z.discriminatedUnion("type", [
    z.object({ type: z.literal("cron"), expression: z.string(), timezone: z.string().nullable(), description: z.string() }),
    z.object({ type: z.literal("interval"), seconds: z.number(), description: z.string() }),
  ]),
  status: z.enum(["active", "paused", "completed"]),
  provider: z.string(),
  model: z.string().nullable(),
  cwd: z.string(),
  createdAt: z.string(),
  nextRunAt: z.string().nullable(),
  lastRunAt: z.string().nullable(),
  runs: z.array(AgentScheduleRunSchema),
});

export type AgentSchedule = z.infer<typeof AgentScheduleSchema>;

export const ScheduleSpecInputSchema = z.object({
  name: z.string(),
  prompt: z.string(),
  cwd: z.string(),
  provider: z.string(),
  schedule: ScheduleSpecSchema,
  timezone: z.string(),
});

export type ScheduleSpecInput = z.infer<typeof ScheduleSpecInputSchema>;

export const listSchedules = defineRpc({
  name: "schedules.list",
  input: z.object({}),
  output: z.object({ schedules: z.array(AgentScheduleSchema) }),
});

export const createSchedule = defineRpc({
  name: "schedules.create",
  input: ScheduleSpecInputSchema,
  output: AgentScheduleSchema,
});

export const updateSchedule = defineRpc({
  name: "schedules.update",
  input: z.object({ id: z.string(), spec: ScheduleSpecInputSchema }),
  output: AgentScheduleSchema,
});

export const runScheduleOnce = defineRpc({
  name: "schedules.run-once",
  input: z.object({ id: z.string() }),
  output: AgentScheduleSchema,
});

export const pauseSchedule = defineRpc({
  name: "schedules.pause",
  input: z.object({ id: z.string() }),
  output: AgentScheduleSchema,
});

export const resumeSchedule = defineRpc({
  name: "schedules.resume",
  input: z.object({ id: z.string() }),
  output: AgentScheduleSchema,
});

export const deleteSchedule = defineRpc({
  name: "schedules.delete",
  input: z.object({ id: z.string() }),
  output: z.object({}),
});
