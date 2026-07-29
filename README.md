# Bogi Installer

Connect your Bogi workspace to Claude Code, Codex, and Cursor.

```bash
npx usebogi@latest install --all
```

Install for one or more specific clients:

```bash
npx usebogi@latest install --claude
npx usebogi@latest install --codex
npx usebogi@latest install --cursor
npx usebogi@latest install --claude --codex
```

Running `npx usebogi@latest` without arguments also installs Bogi for every detected client.

The installer adds the hosted Bogi MCP endpoint and hands authentication to each client's native OAuth flow. It does not ask for, store, or write a Bogi API key.

Learn more at [usebogi.com/mcp](https://usebogi.com/mcp).
