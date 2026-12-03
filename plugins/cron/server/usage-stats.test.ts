import { describe, expect, it } from "vitest";

import { cacheRequestCounts } from "./usage-stats";

describe("cacheRequestCounts", () => {
  it.each([
    { input: 100, cacheRead: 20, cacheWrite: 0, expected: { cacheWarmRequests: 1, cacheColdRequests: 0 } },
    { input: 100, cacheRead: 0, cacheWrite: 0, expected: { cacheWarmRequests: 0, cacheColdRequests: 1 } },
    { input: 0, cacheRead: 0, cacheWrite: 0, expected: { cacheWarmRequests: 0, cacheColdRequests: 0 } },
    { input: 0, cacheRead: 0, cacheWrite: 50, expected: { cacheWarmRequests: 0, cacheColdRequests: 1 } },
    { input: 0, cacheRead: 20, cacheWrite: 0, expected: { cacheWarmRequests: 1, cacheColdRequests: 0 } },
  ])("counts reported cache usage for $input input and $cacheRead cache-read tokens", ({ input, cacheRead, cacheWrite, expected }) => {
    expect(cacheRequestCounts(input, cacheRead, cacheWrite)).toEqual(expected);
  });
});
