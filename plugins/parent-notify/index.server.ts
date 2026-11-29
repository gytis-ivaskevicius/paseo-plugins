import type { PluginServerContext } from "@getpaseo/plugin/server";

import { notifyParent } from "./server/notify";

export default function contribute(server: PluginServerContext) {
  const remove = server.addHook("agent.turn.after", notifyParent);
  return function () {
    remove();
  };
}
