import type { PluginClientContext } from "@getpaseo/plugin/client";

import { RecentAgentsView } from "./client/recent-agents-view";

export default function contribute(client: PluginClientContext) {
  client.addSidebarView({
    id: "recent-agents",
    title: "Recent agents",
    description: "One flat list of agents, newest activity first. Pin rows to keep them on top.",
    Component: RecentAgentsView,
  });

  return function () {};
}
