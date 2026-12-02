---
name: paseo-secrets
description: Manage local gopass entries from bash. Use when listing, reading, adding, or removing secrets.
---

# Paseo Secrets

`gopass` is our centralized secrets store. The user manages entries in the **Secrets** tab on Paseo's **Cron jobs** screen; agents use `gopass` from bash.

**Never read a secret into tool output or session history.** Read only names. Pipe a value straight into the consumer; never echo it, log it, or put it in argv.

```bash
gopass ls
gopass env service/resource curl -H "Authorization: Bearer $API_TOKEN" ...
gopass show -o service/resource username | <consumer>

gopass insert -f service/resource <<'EOF'
---
username: alice
password: hunter2
EOF

gopass rm -f service/resource               # confirm first
```

Keep the `---` header: without it gopass treats line 1 as the password and the first key is unaddressable. `gopass show -o ENTRY FIELD` returns one field; `gopass show -n` returns the raw body. Both are secret output, so never run them bare. Unsupported YAML (comments, nesting) is read-only in the UI.

A secret belongs in the store, never in stdout, logs, argv, or git. Commit the entry name (`ssh/work`), not a `.gpg` file.
