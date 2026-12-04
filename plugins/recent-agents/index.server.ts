import type { PluginServerContext } from "@getpaseo/plugin/server";
import type { PaseoApi } from "@getpaseo/client";

async function hasActiveAgent(paseo: PaseoApi, workspaceId: string, cursor?: string): Promise<boolean> {
  const { entries, pageInfo } = await paseo.agents.list({
    filter: { includeArchived: false, includeBackground: true },
    page: { limit: 100, ...(cursor ? { cursor } : {}) },
  });
  if (entries.some((entry) => entry.agent.workspaceId === workspaceId)) return true;
  return pageInfo.nextCursor ? hasActiveAgent(paseo, workspaceId, pageInfo.nextCursor) : false;
}

export default function contribute(server: PluginServerContext) {
  return server.addHook("agent.archive.after", async ({ agent }, { paseo }) => {
    if (!agent.workspaceId) return;

    if (await hasActiveAgent(paseo, agent.workspaceId)) return;

    await paseo.workspaces.ref(agent.workspaceId).archive();
  });
}