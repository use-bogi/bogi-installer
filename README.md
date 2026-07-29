# Bogi Installer

Connect your Bogi workspace to Claude Code, Codex, and Cursor.

```bash
npx bogi@latest install --all
```

Install for one or more specific clients:

```bash
npx bogi@latest install --claude
npx bogi@latest install --codex
npx bogi@latest install --cursor
npx bogi@latest install --claude --codex
```

Running `npx bogi@latest` without arguments also installs Bogi for every detected client.

The installer adds the hosted Bogi MCP endpoint and hands authentication to each client's native OAuth flow. It does not ask for, store, or write a Bogi API key.

Learn more at [usebogi.com/mcp](https://usebogi.com/mcp).
