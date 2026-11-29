import type { PluginClientContext } from "@getpaseo/plugin/client";

import { WorkspaceHistorySidebarItem } from "./client/sidebar-item";

export default function contribute(client: PluginClientContext) {
  client.addSidebarHeaderItem({
    id: "workspace-history",
    title: "History & new workspace",
    Component: WorkspaceHistorySidebarItem,
  });

  return function () {};
}
