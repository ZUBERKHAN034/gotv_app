import { app } from 'electron';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { constants } from 'node:fs';
import { access } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const SERVICE_ORIGIN = 'http://127.0.0.1:5001';
const STARTUP_TIMEOUT_MS = 20_000;
const STARTUP_ATTEMPTS = 3;
const RETRY_DELAY_MS = 750;
const SHUTDOWN_TIMEOUT_MS = 5_000;

export type JioTVServiceStatus = {
  running: boolean;
  ownership: 'app' | 'external' | 'stopped';
  error: string | null;
};

function redactOutput(value: string): string {
  return value
    .replace(/(token|password|otp|authorization|secret|key)(\s*[:=]\s*)[^\s,;]+/gi, '$1$2[redacted]')
    .replace(/Bearer\s+[^\s]+/gi, 'Bearer [redacted]')
    .replace(/(https?:\/\/[^\s?]+)\?[^\s]+/gi, '$1?[redacted]');
}

async function canExecute(filePath: string): Promise<boolean> {
  try {
    await access(filePath, process.platform === 'win32' ? constants.F_OK : constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export class JioTVGoService {
  private child: ChildProcessWithoutNullStreams | null = null;
  private stopping = false;
  private shuttingDown = false;
  private starting: Promise<void> | null = null;
  private output: string[] = [];
  private status: JioTVServiceStatus = { running: false, ownership: 'stopped', error: null };

  constructor(private readonly onUnexpectedExit: (message: string) => void) {}

  getStatus(): JioTVServiceStatus {
    return { ...this.status };
  }

  hasManagedProcess(): boolean {
    return this.child !== null || this.starting !== null;
  }

  async checkHealth(): Promise<boolean> {
    const healthy = await this.serviceResponds();
    if (healthy) {
      this.status = { running: true, ownership: this.child ? 'app' : 'external', error: null };
    } else if (this.status.running) {
      this.status = {
        running: false,
        ownership: this.child ? 'app' : 'stopped',
        error: this.child ? 'The app-managed Jio TV Go service is not responding.' : 'The external Jio TV Go service is no longer responding.',
      };
    }
    return healthy;
  }

  private async resolveExecutable(): Promise<string | null> {
    const executableName = process.platform === 'win32' ? 'jiotv_go.exe' : 'jiotv_go';
    const candidates = [
      ...(app.isPackaged ? [path.join(process.resourcesPath, 'jiotv_go', executableName)] : []),
      ...(!app.isPackaged ? [path.resolve(__dirname, '..', '..', '..', 'build', 'jiotv_go', executableName)] : []),
      process.env.JIOTV_GO_PATH,
      path.join(os.homedir(), '.jiotv_go', 'bin', executableName),
      ...(process.platform === 'darwin' ? ['/opt/homebrew/bin/jiotv_go', '/usr/local/bin/jiotv_go'] : []),
      ...(process.env.PATH ?? '').split(path.delimiter).map((directory) => path.join(directory, executableName)),
    ].filter((candidate): candidate is string => Boolean(candidate));

    for (const candidate of [...new Set(candidates)]) {
      if (await canExecute(candidate)) return candidate;
    }
    return null;
  }

  private async serviceResponds(): Promise<boolean> {
    try {
      // The home page calls Jio APIs and can stall after Fiber has already
      // started listening. /dashtime is a local, lightweight v3.22.0 route.
      const response = await fetch(`${SERVICE_ORIGIN}/dashtime`, {
        cache: 'no-store',
        signal: AbortSignal.timeout(1_500),
      });
      if (!response.ok || response.headers.get('server') !== 'JioTV Go') return false;
      return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(await response.text());
    } catch {
      return false;
    }
  }

  private rememberOutput(chunk: Buffer): void {
    const lines = redactOutput(chunk.toString('utf8')).split(/\r?\n/).filter(Boolean);
    this.output.push(...lines);
    if (this.output.length > 30) this.output.splice(0, this.output.length - 30);
  }

  private startupFailure(): string {
    const recentOutput = this.output.slice(-12).join('\n');
    return [
      'Jio TV Go did not become ready at http://127.0.0.1:5001.',
      recentOutput || 'The service exited or did not produce startup output.',
    ].join('\n\n');
  }

  async start(): Promise<void> {
    if (this.starting) return this.starting;
    this.starting = this.startWithRetries();
    try {
      await this.starting;
    } finally {
      this.starting = null;
    }
  }

  private async startWithRetries(): Promise<void> {
    if (this.shuttingDown) throw new Error('Jio TV Go is shutting down.');
    if (await this.serviceResponds()) {
      this.status = { running: true, ownership: this.child ? 'app' : 'external', error: null };
      return;
    }

    const executable = await this.resolveExecutable();
    if (!executable) {
      throw new Error('The matching Jio TV Go executable was not found. Rebuild the app with its official platform binary, or set JIOTV_GO_PATH to an installed executable.');
    }

    let lastError = 'The service did not respond.';
    for (let attempt = 1; attempt <= STARTUP_ATTEMPTS; attempt++) {
      if (this.shuttingDown) throw new Error('Jio TV Go is shutting down.');
      if (await this.serviceResponds()) {
        this.status = { running: true, ownership: this.child ? 'app' : 'external', error: null };
        return;
      }
      if (this.child) await this.stop();
      try {
        await this.startAttempt(executable);
        return;
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error);
        if (this.shuttingDown) throw new Error('Jio TV Go is shutting down.');
        if (attempt < STARTUP_ATTEMPTS) {
          await new Promise<void>((resolve) => setTimeout(resolve, RETRY_DELAY_MS * attempt));
        }
      }
    }
    const message = `Jio TV Go could not start after ${STARTUP_ATTEMPTS} attempts.\n\n${lastError}`;
    this.status = { running: false, ownership: 'stopped', error: message };
    throw new Error(message);
  }

  private async startAttempt(executable: string): Promise<void> {
    this.output = [];
    this.stopping = false;
    // Explicitly bind to the address that the desktop client checks.
    const child = spawn(executable, ['--skip-update-check', 'serve', '--host', '127.0.0.1', '--port', '5001'], {
      stdio: 'pipe',
      env: {
        ...process.env,
        JIOTV_PATH_PREFIX: path.join(app.getPath('userData'), 'jiotv_go'),
      },
    });
    this.child = child;
    child.stdout.on('data', (chunk: Buffer) => this.rememberOutput(chunk));
    child.stderr.on('data', (chunk: Buffer) => this.rememberOutput(chunk));

    child.once('error', (error) => {
      this.status = { running: false, ownership: 'stopped', error: error.message };
    });
    child.once('close', (code, signal) => {
      const wasExpected = this.stopping;
      const hadBeenReady = this.status.ownership === 'app';
      this.child = null;
      this.status = {
        running: false,
        ownership: 'stopped',
        error: wasExpected ? null : `Jio TV Go exited (code ${code ?? 'none'}, signal ${signal ?? 'none'}).`,
      };
      if (!wasExpected && hadBeenReady && !this.shuttingDown) this.onUnexpectedExit(this.status.error ?? this.startupFailure());
    });

    const deadline = Date.now() + STARTUP_TIMEOUT_MS;
    while (Date.now() < deadline && !this.shuttingDown) {
      if (await this.serviceResponds()) {
        if (child.exitCode !== null || child.signalCode !== null) break;
        this.status = { running: true, ownership: 'app', error: null };
        return;
      }
      if (child.exitCode !== null || child.signalCode !== null) break;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }

    const message = this.startupFailure();
    await this.stop();
    this.status = { running: false, ownership: 'stopped', error: message };
    throw new Error(message);
  }

  async shutdown(): Promise<void> {
    this.shuttingDown = true;
    await this.stop();
  }

  async stop(): Promise<void> {
    const child = this.child;
    if (!child) return;
    this.stopping = true;

    await new Promise<void>((resolve) => {
      const timeout = setTimeout(() => {
        child.kill('SIGKILL');
      }, SHUTDOWN_TIMEOUT_MS);
      child.once('close', () => {
        clearTimeout(timeout);
        resolve();
      });
      child.kill('SIGTERM');
    });

    this.child = null;
    this.stopping = false;
    this.status = { running: false, ownership: 'stopped', error: null };
  }
}
