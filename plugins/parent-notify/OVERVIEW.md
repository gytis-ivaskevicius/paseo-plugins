# Parent notify

`paseo run` from inside an agent records that agent as the child's parent, but
the CLI path does not register a finish subscription. The parent has to wait or
poll, and a subagent skill that says "wait" cannot do anything else meanwhile.

This plugin closes that loop. When a child agent's turn ends, it sends the
child's final assistant reply to `parentAgentId` as a steered agent message. If
the parent is idle the message starts a turn; if it is busy the message joins
the current turn. Failed turns send the error instead. Canceled turns,
archived parents, and agents without a parent are ignored. The message includes
the child's title and ID, the reply, and the commands to follow up or archive;
Paseo wraps it in its own `agent-message` envelope.

## Trade-offs

- Every agent with a `parentAgentId` is reported, including children created by
  Paseo's MCP `create_agent`/`send_agent_prompt`. Those already get a finish
  subscription for the first turn; pass `notifyOnFinish: false` there to keep
  only this plugin's notifications.
- A follow-up sent to a still-running child does not interrupt it. Use
  `paseo stop` when the parent wants to interrupt.

## Install

```sh
paseo plugin add git:gytis-ivaskevicius/paseo-plugins:plugins/parent-notify
```

For local development:

```sh
paseo plugin add ./plugins/parent-notify
```

No settings and no client bundle.
