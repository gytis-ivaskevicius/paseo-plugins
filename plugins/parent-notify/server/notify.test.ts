import type { AgentTimelineItem } from "@getpaseo/protocol/agent-types";
import { describe, expect, it } from "vitest";

import {
  assistantTextForTurn,
  formatTurnMessage,
} from "./notify";

function assistant(text: string): AgentTimelineItem {
  return { type: "assistant_message", text };
}

function user(text: string): AgentTimelineItem {
  return { type: "user_message", text };
}

describe("assistantTextForTurn", function () {
  const cases: Array<{
    name: string;
    items: AgentTimelineItem[];
    expected: string;
  }> = [
    {
      name: "keeps assistant messages after the latest user message",
      items: [
        assistant("old answer"),
        user("new prompt"),
        assistant("first part"),
        assistant("second part"),
      ],
      expected: "first part\n\nsecond part",
    },
    {
      name: "ignores non-assistant items",
      items: [
        { type: "reasoning", text: "thinking" },
        assistant("the answer"),
      ],
      expected: "the answer",
    },
    {
      name: "returns nothing for an empty timeline",
      items: [],
      expected: "",
    },
  ];

  it.each(cases)("$name", function ({ items, expected }) {
    expect(assistantTextForTurn(items)).toBe(expected);
  });
});

describe("formatTurnMessage", function () {
  it("includes the reply and the follow-up commands", function () {
    const message = formatTurnMessage({
      agentId: "child-1",
      title: "rate limiter",
      outcome: { kind: "completed" },
      text: "Done. Tests pass.",
    });

    expect(message).toContain('Subagent "rate limiter" (child-1) finished:');
    expect(message).toContain("\n\nDone. Tests pass.\n\n");
    expect(message).toContain("paseo send --no-wait child-1");
    expect(message).toContain("paseo archive child-1");
  });

  it("reports a failed turn without fetching a reply", function () {
    const message = formatTurnMessage({
      agentId: "child-2",
      title: null,
      outcome: { kind: "failed", error: { message: "provider crashed" } },
      text: "",
    });

    expect(message).toContain('Subagent "untitled" (child-2) errored: provider crashed');
    expect(message).toContain("paseo archive child-2");
  });

  it("keeps a placeholder when the turn has no assistant text", function () {
    const message = formatTurnMessage({
      agentId: "child-3",
      title: "quiet",
      outcome: { kind: "completed" },
      text: "   ",
    });

    expect(message).toContain("(the turn ended without an assistant message)");
  });

  it("includes a long reply in full", function () {
    const text = `${"x".repeat(10_000)}END`;
    const message = formatTurnMessage({
      agentId: "child-4",
      title: "verbose",
      outcome: { kind: "completed" },
      text,
    });

    expect(message).toContain(text);
  });
});
