import { spawnSync } from 'node:child_process';
import packageJson from '../package.json';

export const BOGI_MCP_ENDPOINT = 'https://usebogi.com/api/v1/mcp';

type ClientId = 'claude' | 'codex' | 'cursor';

const CLIENT_IDS: readonly ClientId[] = ['claude', 'codex', 'cursor'];
const CLIENT_LABELS: Record<ClientId, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  cursor: 'Cursor',
};

export interface CommandResult {
  status: number | null;
  stdout: string;
  stderr: string;
  error?: string;
}

export interface CommandOptions {
  interactive?: boolean;
}

export type CommandRunner = (
  command: string,
  args: string[],
  options?: CommandOptions
) => CommandResult;

interface CliDependencies {
  runner?: CommandRunner;
  log?: (message: string) => void;
}

interface ParsedInstallArgs {
  all: boolean;
  clients: ClientId[];
}

class InstallError extends Error {}

const HELP = `Connect Bogi to your AI clients.

Usage:
  usebogi
  usebogi install --all
  usebogi install --claude
  usebogi install --codex
  usebogi install --cursor

Options:
  --all       Install for every detected client
  --claude    Install for Claude Code
  --codex     Install for Codex
  --cursor    Install for Cursor
  -h, --help  Show help
  -v, --version  Show version`;

export function defaultCommandRunner(
  command: string,
  args: string[],
  options: CommandOptions = {}
): CommandResult {
  if (options.interactive) {
    const result = spawnSync(command, args, { stdio: 'inherit' });
    return {
      status: result.status,
      stdout: '',
      stderr: '',
      ...(result.error ? { error: result.error.message } : {}),
    };
  }

  const result = spawnSync(command, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return {
    status: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    ...(result.error ? { error: result.error.message } : {}),
  };
}

function parseInstallArgs(args: string[]): ParsedInstallArgs {
  const remaining = args[0] === 'install' ? args.slice(1) : args;
  const clients = new Set<ClientId>();
  let all = remaining.length === 0;

  for (const arg of remaining) {
    if (arg === '--all') {
      all = true;
      continue;
    }
    if (arg === '--claude') {
      clients.add('claude');
      continue;
    }
    if (arg === '--codex') {
      clients.add('codex');
      continue;
    }
    if (arg === '--cursor') {
      clients.add('cursor');
      continue;
    }
    if (!arg.startsWith('-')) {
      throw new InstallError(`Unknown command: ${arg}`);
    }
    throw new InstallError(`Unknown option: ${arg}`);
  }

  if (!all && clients.size === 0) {
    all = true;
  }

  return {
    all,
    clients: all ? [...CLIENT_IDS] : CLIENT_IDS.filter((client) => clients.has(client)),
  };
}

function commandSucceeded(result: CommandResult): boolean {
  return result.status === 0;
}

function resultDetails(result: CommandResult): string {
  return result.stderr.trim() || result.stdout.trim() || result.error || 'command failed';
}

function ensureCommand(result: CommandResult, description: string): void {
  if (!commandSucceeded(result)) {
    throw new InstallError(`${description}: ${resultDetails(result)}`);
  }
}

function isClientAvailable(client: ClientId, runner: CommandRunner): boolean {
  return commandSucceeded(runner(client, ['--version']));
}

function normalizeUrl(value: string): string {
  return value.trim().replace(/\/+$/, '');
}

function ensureExpectedUrl(
  client: ClientId,
  configuredUrl: string | undefined,
  removalHint: string
): void {
  if (!configuredUrl) {
    throw new InstallError(
      `${CLIENT_LABELS[client]} already has an unreadable MCP server named "bogi". ${removalHint}`
    );
  }
  if (normalizeUrl(configuredUrl) !== normalizeUrl(BOGI_MCP_ENDPOINT)) {
    throw new InstallError(
      `${CLIENT_LABELS[client]} already has "bogi" pointing to ${configuredUrl}. ${removalHint}`
    );
  }
}

function installClaude(runner: CommandRunner, log: (message: string) => void): void {
  const existing = runner('claude', ['mcp', 'get', 'bogi']);
  if (commandSucceeded(existing)) {
    const configuredUrl = existing.stdout.match(/^\s*URL:\s*(\S+)\s*$/im)?.[1];
    ensureExpectedUrl(
      'claude',
      configuredUrl,
      'Remove it with `claude mcp remove bogi`, then run this installer again.'
    );

    if (/^\s*Status:.*\bConnected\b/im.test(existing.stdout)) {
      log('✓ Claude Code already connected');
      return;
    }

    ensureCommand(
      runner('claude', ['mcp', 'login', 'bogi'], { interactive: true }),
      'Claude Code sign-in failed'
    );
    log('✓ Claude Code connected');
    return;
  }

  ensureCommand(
    runner(
      'claude',
      ['mcp', 'add', '--transport', 'http', '--scope', 'user', 'bogi', BOGI_MCP_ENDPOINT],
      { interactive: true }
    ),
    'Could not add Bogi to Claude Code'
  );
  ensureCommand(
    runner('claude', ['mcp', 'login', 'bogi'], { interactive: true }),
    'Claude Code sign-in failed'
  );
  log('✓ Claude Code connected');
}

function readCodexUrl(result: CommandResult): string | undefined {
  try {
    const parsed = JSON.parse(result.stdout) as {
      transport?: { type?: unknown; url?: unknown };
    };
    return typeof parsed.transport?.url === 'string' ? parsed.transport.url : undefined;
  } catch {
    return undefined;
  }
}

function installCodex(runner: CommandRunner, log: (message: string) => void): void {
  const existing = runner('codex', ['mcp', 'get', 'bogi', '--json']);
  if (commandSucceeded(existing)) {
    ensureExpectedUrl(
      'codex',
      readCodexUrl(existing),
      'Remove it with `codex mcp remove bogi`, then run this installer again.'
    );
    log('✓ Codex already configured');
    return;
  }

  ensureCommand(
    runner('codex', ['mcp', 'add', 'bogi', '--url', BOGI_MCP_ENDPOINT], {
      interactive: true,
    }),
    'Could not add Bogi to Codex'
  );
  ensureCommand(
    runner('codex', ['mcp', 'login', 'bogi'], { interactive: true }),
    'Codex sign-in failed'
  );
  log('✓ Codex connected');
}

function installCursor(runner: CommandRunner, log: (message: string) => void): void {
  const definition = JSON.stringify({
    name: 'bogi',
    url: BOGI_MCP_ENDPOINT,
  });
  ensureCommand(
    runner('cursor', ['--add-mcp', definition], { interactive: true }),
    'Could not open the Bogi installer in Cursor'
  );
  log('✓ Opened Bogi in Cursor — finish authorization there');
}

function installClient(
  client: ClientId,
  runner: CommandRunner,
  log: (message: string) => void
): void {
  if (client === 'claude') {
    installClaude(runner, log);
    return;
  }
  if (client === 'codex') {
    installCodex(runner, log);
    return;
  }
  installCursor(runner, log);
}

export function runCli(args: string[], dependencies: CliDependencies = {}): number {
  const runner = dependencies.runner ?? defaultCommandRunner;
  const log = dependencies.log ?? console.log;

  if (args.includes('--help') || args.includes('-h')) {
    log(HELP);
    return 0;
  }
  if (args.includes('--version') || args.includes('-v')) {
    log(packageJson.version);
    return 0;
  }

  let parsed: ParsedInstallArgs;
  try {
    parsed = parseInstallArgs(args);
  } catch (error) {
    log(`Error: ${error instanceof Error ? error.message : String(error)}`);
    log(HELP);
    return 1;
  }

  log('Bogi');
  log('');

  let installed = 0;
  let failures = 0;

  for (const client of parsed.clients) {
    if (!isClientAvailable(client, runner)) {
      if (parsed.all) {
        log(`○ ${CLIENT_LABELS[client]} not found, skipped`);
      } else {
        log(`✗ ${CLIENT_LABELS[client]} is not installed or is not on PATH`);
        failures += 1;
      }
      continue;
    }

    try {
      installClient(client, runner, log);
      installed += 1;
    } catch (error) {
      log(`✗ ${error instanceof Error ? error.message : String(error)}`);
      failures += 1;
    }
  }

  if (installed === 0 && failures === 0) {
    log('');
    log('No supported AI clients were detected.');
    return 1;
  }

  if (failures > 0) {
    return 1;
  }

  log('');
  log('Bogi is ready. Ask your agent to use your Bogi workspace.');
  return 0;
}
