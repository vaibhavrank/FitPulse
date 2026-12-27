import { SERVER_START_MS } from './client';

/** A running server answers sooner than this. */
const SLOW_MS = 4_000;

/**
 * Starts servers that free hosting has stopped while nobody used them. Scoring needs this
 * after a workout is sent too, because only a request wakes it to count the workout.
 */
export class ServerWaker {
  /** Called when a server turns out to be starting, and again when all have answered. */
  onStarting: (starting: boolean) => void = () => {};

  private running: Promise<void> | null = null;

  constructor(private readonly healthUrls: string[]) {}

  /** Safe to call at any time. Never fails: requests report their own errors. */
  wake(): Promise<void> {
    this.running ??= this.run().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async run(): Promise<void> {
    const slow = setTimeout(() => this.onStarting(true), SLOW_MS);
    try {
      await Promise.all(this.healthUrls.map(ping));
    } finally {
      clearTimeout(slow);
      this.onStarting(false);
    }
  }
}

async function ping(url: string): Promise<void> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), SERVER_START_MS);
  try {
    await fetch(url, { signal: abort.signal });
  } catch {
    // Offline, or the server did not start in time.
  } finally {
    clearTimeout(timer);
  }
}
