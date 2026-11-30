import type {
  PluginClientContext,
  PluginScreenProps,
} from "@getpaseo/plugin/client";

import {
  HistoryScreen,
  HISTORY_SCREEN_ID,
  HISTORY_SCREEN_TITLE,
  NewWorkspaceScreen,
  NEW_WORKSPACE_SCREEN_ID,
  NEW_WORKSPACE_SCREEN_TITLE,
} from "./client/screen";
import { WorkspaceHistorySidebarItem } from "./client/sidebar-item";

export default function contribute(client: PluginClientContext) {
  function HistoryRoute(props: PluginScreenProps) {
    return <HistoryScreen {...props} openScreen={client.openScreen} />;
  }

  function NewWorkspaceRoute(props: PluginScreenProps) {
    return <NewWorkspaceScreen {...props} openScreen={client.openScreen} />;
  }

  client.addScreen({
    id: HISTORY_SCREEN_ID,
    title: HISTORY_SCREEN_TITLE,
    Component: HistoryRoute,
  });
  client.addScreen({
    id: NEW_WORKSPACE_SCREEN_ID,
    title: NEW_WORKSPACE_SCREEN_TITLE,
    Component: NewWorkspaceRoute,
  });
  client.addSidebarHeaderItem({
    id: "workspace-history",
    title: "History & new workspace",
    Component: WorkspaceHistorySidebarItem,
  });

  return function () {};
}
