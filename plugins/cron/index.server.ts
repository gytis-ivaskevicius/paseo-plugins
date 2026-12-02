import type { PluginServerContext } from "@getpaseo/plugin/server";

import {
  acknowledgeJobHandler,
  clearJobLogHandler,
  createJobHandler,
  deleteJobHandler,
  listJobsHandler,
  readJobHealthHandler,
  readJobLogHandler,
  runJobHandler,
  setJobEnabledHandler,
  startScheduler,
  stopJobHandler,
  stopScheduler,
  updateJobHandler,
} from "./server/jobs";
import {
  acknowledgeJob,
  clearJobLog,
  createJob,
  deleteJob,
  listJobs,
  readJobHealth,
  readJobLog,
  runJob,
  setJobEnabled,
  stopJob,
  updateJob,
} from "./shared/jobs";
import {
  createSchedule,
  deleteSchedule,
  listSchedules,
  pauseSchedule,
  resumeSchedule,
  runScheduleOnce,
  updateSchedule,
} from "./shared/schedules";
import {
  createScheduleHandler,
  deleteScheduleHandler,
  listSchedulesHandler,
  pauseScheduleHandler,
  resumeScheduleHandler,
  runScheduleOnceHandler,
  updateScheduleHandler,
} from "./server/schedules";
import {
  getEntry,
  listEntries,
  removeEntry,
  setEntry,
} from "./server/secrets";
import { readHostStats, startHostSampler, stopHostSampler } from "./server/host-stats";
import { readUsageStats, startUsageScanner, stopUsageScanner } from "./server/usage-stats";
import { readJobStats } from "./server/job-stats";
import { hostStats, jobStats, usageStats } from "./shared/stats";
import {
  secretsGet,
  secretsList,
  secretsRemove,
  secretsSet,
} from "./shared/secrets";

export default function contribute(server: PluginServerContext) {
  server.handle(listJobs, listJobsHandler);
  server.handle(createJob, createJobHandler);
  server.handle(updateJob, updateJobHandler);
  server.handle(deleteJob, deleteJobHandler);
  server.handle(runJob, runJobHandler);
  server.handle(setJobEnabled, setJobEnabledHandler);
  server.handle(readJobLog, readJobLogHandler);
  server.handle(readJobHealth, readJobHealthHandler);
  server.handle(acknowledgeJob, acknowledgeJobHandler);
  server.handle(clearJobLog, clearJobLogHandler);
  server.handle(stopJob, stopJobHandler);
  server.handle(listSchedules, listSchedulesHandler);
  server.handle(createSchedule, createScheduleHandler);
  server.handle(updateSchedule, updateScheduleHandler);
  server.handle(runScheduleOnce, runScheduleOnceHandler);
  server.handle(pauseSchedule, pauseScheduleHandler);
  server.handle(resumeSchedule, resumeScheduleHandler);
  server.handle(deleteSchedule, deleteScheduleHandler);
  server.handle(secretsList, listEntries);
  server.handle(secretsGet, getEntry);
  server.handle(secretsSet, setEntry);
  server.handle(secretsRemove, removeEntry);
  server.handle(hostStats, (input) => readHostStats(input.range));
  server.handle(usageStats, (input) => readUsageStats(input.days));
  server.handle(jobStats, (input) => readJobStats(input.days));

  // The daemon is the scheduler: its plugin subprocess holds one cron timer
  // per armed job, so arming happens on load and the cleanup stops the timers.
  void startScheduler().catch((error: unknown) => {
    console.error("[paseo-cron] could not arm the schedules:", error);
  });
  startHostSampler();
  startUsageScanner();

  return () => {
    stopScheduler();
    stopHostSampler();
    stopUsageScanner();
  };
}
