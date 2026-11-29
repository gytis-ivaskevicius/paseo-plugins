import type {
  PluginHookContext,
  PluginHookEvents,
  PluginTurnOutcome,
} from "@getpaseo/plugin/server";
import type { AgentTimelineItem } from "@getpaseo/protocol/agent-types";

export function assistantTextForTurn(
  items: readonly AgentTimelineItem[],
): string {
  const lastUser = items
    .map((item) => item.type)
    .lastIndexOf("user_message");
  return items
    .slice(lastUser + 1)
    .flatMap((item) =>
      item.type === "assistant_message" && item.text.trim()
        ? [item.text.trim()]
        : [],
    )
    .join("\n\n");
}

export function formatTurnMessage(input: {
  agentId: string;
  title: string | null;
  outcome: PluginTurnOutcome;
  text: string;
}): string {
  const name = `Subagent "${input.title?.trim() || "untitled"}" (${input.agentId})`;
  const next = `Follow up with paseo send --no-wait ${input.agentId} "<message>", or clean up with paseo archive ${input.agentId}.`;

  if (input.outcome.kind === "failed") {
    return [
      `${name} errored: ${input.outcome.error.message}`,
      "",
      next,
    ].join("\n");
  }

  const body =
    input.text.trim() || "(the turn ended without an assistant message)";
  return [`${name} finished:`, "", body, "", next].join("\n");
}

async function latestReplyText(
  context: PluginHookContext,
  event: PluginHookEvents["agent.turn.after"],
): Promise<string> {
  const page = await context.paseo.agents
    .ref(event.agent.id)
    .timeline.refetch({ direction: "tail", limit: 1, wholeTurns: true });
  return assistantTextForTurn(
    page.entries
      .filter((entry) => event.turnId === null || entry.turnId === event.turnId)
      .map((entry) => entry.item),
  );
}

export async function notifyParent(
  event: PluginHookEvents["agent.turn.after"],
  context: PluginHookContext,
): Promise<void> {
  const parentAgentId = event.agent.parentAgentId;
  if (!parentAgentId || event.outcome.kind === "canceled") return;

  const parent = context.paseo.agents.ref(parentAgentId);
  const snapshot = await parent.refresh().catch(function () {
    return null;
  });
  if (!snapshot || snapshot.agent.archivedAt) return;

  const text =
    event.outcome.kind === "completed"
      ? await latestReplyText(context, event)
      : "";

  await parent.send(
    formatTurnMessage({
      agentId: event.agent.id,
      title: event.agent.title,
      outcome: event.outcome,
      text,
    }),
    {
      sourceAgentId: event.agent.id,
      activeTurnBehavior: "steer",
    },
  );
}
