import type { PluginOpenScreenInput, PluginScreenParams } from "@getpaseo/plugin/client";

/**
 * The plugin's one screen. Also the sidebar item's id, which is not a free
 * choice: Settings > Sidebar keys its ordering and hidden state on the item id,
 * and a saved `/plugin/paseo-cron/sidebar/jobs` link resolves to the screen
 * of the same id, so renaming either loses both.
 */
export const JOBS_SCREEN_ID = "jobs";
export const JOBS_TITLE = "Cron jobs";

/**
 * The screen param naming the item to open on. It is read when the screen
 * mounts, and every `openScreen` mounts a new instance — the host's stack
 * pushes a route per call — so it names the item the screen was *opened* on:
 * the sidebar's popover opens a failing item with it, and a reload or a link
 * comes back to that item. Presses inside the screen do not move it.
 *
 * The value carries the kind so one param serves both shell jobs and agent
 * schedules. Bare ids from older links mean shell jobs.
 */
export const JOB_PARAM = "job";

export type ItemKind = "command" | "agent";

export type ItemKey = `job:${string}` | `schedule:${string}`;

export function jobKey(id: string): ItemKey {
  return `job:${id}`;
}

export function scheduleKey(id: string): ItemKey {
  return `schedule:${id}`;
}

export function itemKey(value: string): ItemKey {
  return value.startsWith("schedule:") ? scheduleKey(value.slice("schedule:".length)) : jobKey(value.replace(/^job:/, ""));
}

export function keyId(key: ItemKey): string {
  return key.slice(key.indexOf(":") + 1);
}

/** The item the screen's params name, or null when they name none. */
export function requestedItem(params: PluginScreenParams): ItemKey | null {
  const value = params[JOB_PARAM];
  return value === undefined || value === "" ? null : itemKey(value);
}

/** The input that opens the screen on `key`, or on no item when null. */
export function jobsScreenInput(key: ItemKey | string | null): PluginOpenScreenInput {
  return { screenId: JOBS_SCREEN_ID, params: key === null ? {} : { [JOB_PARAM]: key } };
}

/**
 * What the screen's right-hand side shows. Only the item it is about travels in
 * the URL; whether that item is viewed or edited, and an open new-item form,
 * are the screen's own.
 */
export type Pane = { kind: "empty" } | { kind: "view"; id: ItemKey } | { kind: "edit"; id: ItemKey } | { kind: "new" };

/** The item a pane is about, which is what the screen's URL names. */
export function paneItem(pane: Pane): ItemKey | null {
  return pane.kind === "view" || pane.kind === "edit" ? pane.id : null;
}

/**
 * The pane for a URL naming `requested`: `current` when it is already about
 * that item (so an open form survives), otherwise the item's detail, or nothing.
 */
export function paneFor(requested: ItemKey | null, current: Pane): Pane {
  if (paneItem(current) === requested) return current;
  return requested === null ? { kind: "empty" } : { kind: "view", id: requested };
}
