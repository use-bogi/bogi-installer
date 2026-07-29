import { describe, expect, it } from 'vitest';
import {
  BOGI_MCP_ENDPOINT,
  runCli,
  type CommandOptions,
  type CommandResult,
  type CommandRunner,
} from './index';

interface Invocation {
  command: string;
  args: string[];
  options: CommandOptions;
}

function result(
  status: number | null,
  options: Partial<Omit<CommandResult, 'status'>> = {}
): CommandResult {
  return {
    status,
    stdout: options.stdout ?? '',
    stderr: options.stderr ?? '',
    ...(options.error ? { error: options.error } : {}),
  };
}

function createHarness(handler: (invocation: Invocation) => CommandResult): {
  runner: CommandRunner;
  invocations: Invocation[];
  logs: string[];
  log: (message: string) => void;
} {
  const invocations: Invocation[] = [];
  const logs: string[] = [];
  return {
    invocations,
    logs,
    log: (message) => logs.push(message),
    runner: (command, args, options = {}) => {
      const invocation = { command, args, options };
      invocations.push(invocation);
      return handler(invocation);
    },
  };
}

function invocationKey(invocation: Invocation): string {
  return [invocation.command, ...invocation.args].join(' ');
}

describe('bogi install CLI', () => {
  it('installs all detected clients when run without arguments', () => {
    const harness = createHarness((invocation) => {
      const key = invocationKey(invocation);
      if (key === 'claude --version' || key === 'codex --version' || key === 'cursor --version') {
        return result(0);
      }
      if (key === 'claude mcp get bogi' || key === 'codex mcp get bogi --json') {
        return result(1);
      }
      return result(0);
    });

    expect(runCli([], harness)).toBe(0);
    expect(harness.invocations).toContainEqual({
      command: 'claude',
      args: ['mcp', 'add', '--transport', 'http', '--scope', 'user', 'bogi', BOGI_MCP_ENDPOINT],
      options: { interactive: true },
    });
    expect(harness.invocations).toContainEqual({
      command: 'claude',
      args: ['mcp', 'login', 'bogi'],
      options: { interactive: true },
    });
    expect(harness.invocations).toContainEqual({
      command: 'codex',
      args: ['mcp', 'add', 'bogi', '--url', BOGI_MCP_ENDPOINT],
      options: { interactive: true },
    });
    expect(harness.invocations).toContainEqual({
      command: 'codex',
      args: ['mcp', 'login', 'bogi'],
      options: { interactive: true },
    });
    expect(harness.invocations).toContainEqual({
      command: 'cursor',
      args: [
        '--add-mcp',
        JSON.stringify({
          name: 'bogi',
          url: BOGI_MCP_ENDPOINT,
        }),
      ],
      options: { interactive: true },
    });
  });

  it('installs only explicitly selected clients', () => {
    const harness = createHarness((invocation) => {
      if (invocationKey(invocation) === 'codex mcp get bogi --json') {
        return result(1);
      }
      return result(0);
    });

    expect(runCli(['install', '--codex'], harness)).toBe(0);
    expect(harness.invocations.map(invocationKey)).toEqual([
      'codex --version',
      'codex mcp get bogi --json',
      `codex mcp add bogi --url ${BOGI_MCP_ENDPOINT}`,
      'codex mcp login bogi',
    ]);
  });

  it('does not replace an existing correct Claude Code connection', () => {
    const harness = createHarness((invocation) => {
      if (invocationKey(invocation) === 'claude mcp get bogi') {
        return result(0, {
          stdout: `bogi:
  Status: ✔ Connected
  Type: http
  URL: ${BOGI_MCP_ENDPOINT}
`,
        });
      }
      return result(0);
    });

    expect(runCli(['install', '--claude'], harness)).toBe(0);
    expect(harness.invocations.map(invocationKey)).toEqual([
      'claude --version',
      'claude mcp get bogi',
    ]);
    expect(harness.logs).toContain('✓ Claude Code already connected');
  });

  it('logs in an existing disconnected Claude Code connection', () => {
    const harness = createHarness((invocation) => {
      if (invocationKey(invocation) === 'claude mcp get bogi') {
        return result(0, {
          stdout: `bogi:
  Status: ! Needs authentication
  Type: http
  URL: ${BOGI_MCP_ENDPOINT}
`,
        });
      }
      return result(0);
    });

    expect(runCli(['install', '--claude'], harness)).toBe(0);
    expect(harness.invocations.map(invocationKey)).toEqual([
      'claude --version',
      'claude mcp get bogi',
      'claude mcp login bogi',
    ]);
  });

  it('does not replace an existing correct Codex connection', () => {
    const harness = createHarness((invocation) => {
      if (invocationKey(invocation) === 'codex mcp get bogi --json') {
        return result(0, {
          stdout: JSON.stringify({
            name: 'bogi',
            transport: { type: 'streamable_http', url: BOGI_MCP_ENDPOINT },
          }),
        });
      }
      return result(0);
    });

    expect(runCli(['install', '--codex'], harness)).toBe(0);
    expect(harness.invocations.map(invocationKey)).toEqual([
      'codex --version',
      'codex mcp get bogi --json',
    ]);
    expect(harness.logs).toContain('✓ Codex already configured');
  });

  it('refuses to overwrite a conflicting server name', () => {
    const harness = createHarness((invocation) => {
      if (invocationKey(invocation) === 'codex mcp get bogi --json') {
        return result(0, {
          stdout: JSON.stringify({
            name: 'bogi',
            transport: { type: 'streamable_http', url: 'https://example.com/mcp' },
          }),
        });
      }
      return result(0);
    });

    expect(runCli(['install', '--codex'], harness)).toBe(1);
    expect(harness.invocations.map(invocationKey)).toEqual([
      'codex --version',
      'codex mcp get bogi --json',
    ]);
    expect(harness.logs.join('\n')).toContain(
      'Codex already has "bogi" pointing to https://example.com/mcp'
    );
  });

  it('skips missing clients for --all but fails for an explicit target', () => {
    const allHarness = createHarness(() => result(null, { error: 'spawn ENOENT' }));
    expect(runCli(['install', '--all'], allHarness)).toBe(1);
    expect(allHarness.logs).toContain('○ Claude Code not found, skipped');
    expect(allHarness.logs).toContain('No supported AI clients were detected.');

    const explicitHarness = createHarness(() => result(null, { error: 'spawn ENOENT' }));
    expect(runCli(['install', '--cursor'], explicitHarness)).toBe(1);
    expect(explicitHarness.logs).toContain('✗ Cursor is not installed or is not on PATH');
  });

  it('prints help without probing clients', () => {
    const harness = createHarness(() => result(0));

    expect(runCli(['--help'], harness)).toBe(0);
    expect(harness.invocations).toHaveLength(0);
    expect(harness.logs.join('\n')).toContain('usebogi install --all');
  });
});
