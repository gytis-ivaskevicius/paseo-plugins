import { Linking, Platform } from "react-native";

export function openNewProject(): void {
  openAppPath("/open-project");
}

export function openArchivedWorkspace(hostId: string, workspaceId: string): void {
  openAppPath(
    `/h/${encodeURIComponent(hostId)}/workspace/${encodeURIComponent(workspaceId)}`,
  );
}

export function openAgent(hostId: string, agentId: string): void {
  openAppPath(`/h/${encodeURIComponent(hostId)}/agent/${encodeURIComponent(agentId)}`);
}

function openAppPath(path: string): void {
  if (Platform.OS === "web") {
    if (typeof window !== "undefined") window.location.assign(path);
    return;
  }
  void Linking.openURL(`paseo:${path}`).catch(() => undefined);
}
