import type {
  PluginClientContext,
  PluginScreenProps,
} from "@getpaseo/plugin/client";
import { useHosts } from "@getpaseo/plugin/client";

import { HistoryContent, type HistoryMode } from "./history-content";

export const HISTORY_SCREEN_ID = "history";
export const HISTORY_SCREEN_TITLE = "History";
export const NEW_WORKSPACE_SCREEN_ID = "new-workspace";
export const NEW_WORKSPACE_SCREEN_TITLE = "New workspace";

type ScreenProps = PluginScreenProps & {
  openScreen: PluginClientContext["openScreen"];
};

function Screen({
  openScreen,
  initialMode,
  ...props
}: ScreenProps & { initialMode: HistoryMode }) {
  const hosts = useHosts();
  return (
    <HistoryContent
      {...props}
      hosts={hosts}
      initialMode={initialMode}
      onModeChange={(mode) =>
        openScreen({
          screenId:
            mode === "new" ? NEW_WORKSPACE_SCREEN_ID : HISTORY_SCREEN_ID,
        })
      }
    />
  );
}

export function HistoryScreen(props: ScreenProps) {
  return <Screen {...props} initialMode="history" />;
}

export function NewWorkspaceScreen(props: ScreenProps) {
  return <Screen {...props} initialMode="new" />;
}
