import { describe, expect, it } from "vitest";

import {
  JOBS_SCREEN_ID,
  jobKey,
  jobsScreenInput,
  paneFor,
  paneItem,
  requestedItem,
  scheduleKey,
} from "./screen";

describe("requestedItem", () => {
  it("reads both kinds from the item param", () => {
    expect(requestedItem({ job: "nightly-backup" })).toBe("job:nightly-backup");
    expect(requestedItem({ job: scheduleKey("abc") })).toBe("schedule:abc");
  });

  it("is null for no param or an empty one", () => {
    expect(requestedItem({})).toBeNull();
    expect(requestedItem({ job: "" })).toBeNull();
  });
});

describe("jobsScreenInput", () => {
  it("names the item, or none", () => {
    expect(jobsScreenInput(jobKey("nightly-backup"))).toEqual({
      screenId: JOBS_SCREEN_ID,
      params: { job: "job:nightly-backup" },
    });
    expect(jobsScreenInput(null)).toEqual({ screenId: JOBS_SCREEN_ID, params: {} });
  });

  it("round-trips through requestedItem", () => {
    expect(requestedItem(jobsScreenInput(jobKey("a")).params ?? {})).toBe("job:a");
    expect(requestedItem(jobsScreenInput(scheduleKey("b")).params ?? {})).toBe("schedule:b");
    expect(requestedItem(jobsScreenInput(null).params ?? {})).toBeNull();
  });
});

describe("paneItem", () => {
  it("is the item a view or an edit is about", () => {
    expect(paneItem({ kind: "view", id: jobKey("a") })).toBe("job:a");
    expect(paneItem({ kind: "edit", id: scheduleKey("b") })).toBe("schedule:b");
  });

  it("is null for the empty pane and the new form", () => {
    expect(paneItem({ kind: "empty" })).toBeNull();
    expect(paneItem({ kind: "new" })).toBeNull();
  });
});

describe("paneFor", () => {
  it("keeps a pane already about the requested item, so an open form survives", () => {
    const editing = { kind: "edit", id: jobKey("a") } as const;
    expect(paneFor(jobKey("a"), editing)).toBe(editing);
  });

  it("keeps the new form when no item is requested", () => {
    const creating = { kind: "new" } as const;
    expect(paneFor(null, creating)).toBe(creating);
  });

  it("opens the requested item's detail over anything else", () => {
    const requested = scheduleKey("b");
    expect(paneFor(requested, { kind: "edit", id: jobKey("a") })).toEqual({ kind: "view", id: requested });
    expect(paneFor(requested, { kind: "new" })).toEqual({ kind: "view", id: requested });
    expect(paneFor(requested, { kind: "empty" })).toEqual({ kind: "view", id: requested });
  });

  it("closes an item's pane when no item is requested", () => {
    expect(paneFor(null, { kind: "view", id: jobKey("a") })).toEqual({ kind: "empty" });
    expect(paneFor(null, { kind: "edit", id: scheduleKey("a") })).toEqual({ kind: "empty" });
  });
});
