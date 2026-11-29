# Paseo parent notify

Send a subagent's final reply back to the agent that launched it.

`paseo run` from an agent sets `parentAgentId`, but does not notify the parent
when the child finishes. This plugin does. The parent receives the reply as an
agent message and can follow up with `paseo send --no-wait <id> "..."` or clean
up with `paseo archive <id>`.

Install:

```sh
paseo plugin add git:gytis-ivaskevicius/paseo-plugins:plugins/parent-notify
```

See [OVERVIEW.md](OVERVIEW.md) for behavior and trade-offs.
