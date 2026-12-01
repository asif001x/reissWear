import { describe, expect, it, vi } from 'vitest';
import { createShutdownHandler } from '../src/lib/gracefulShutdown.js';

const silentLogger = { info: vi.fn(), error: vi.fn() };

describe('graceful shutdown', () => {
  it('closes the server, runs cleanup in order, then exits with the given code', async () => {
    const calls = [];
    const server = {
      close: vi.fn((cb) => {
        calls.push('close');
        cb();
      }),
      closeIdleConnections: vi.fn(() => calls.push('closeIdle')),
    };
    const exit = vi.fn();
    const shutdown = createShutdownHandler({
      server,
      logger: silentLogger,
      cleanup: [async () => calls.push('db')],
      exit,
    });

    await shutdown('SIGTERM');
    await shutdown('SIGTERM'); // second signal is ignored

    expect(calls).toEqual(['close', 'closeIdle', 'db']);
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(0);
  });

  it('forces exit(1) when closing hangs past the timeout', async () => {
    vi.useFakeTimers();
    const exit = vi.fn();
    const shutdown = createShutdownHandler({
      server: { close: vi.fn() }, // never calls back
      logger: silentLogger,
      timeoutMs: 1000,
      exit,
    });
    shutdown('SIGTERM');
    await vi.advanceTimersByTimeAsync(1000);
    expect(exit).toHaveBeenCalledWith(1);
    vi.useRealTimers();
  });

  it('exits with 1 when cleanup fails', async () => {
    const exit = vi.fn();
    const shutdown = createShutdownHandler({
      server: { close: (cb) => cb() },
      logger: silentLogger,
      cleanup: [() => Promise.reject(new Error('db close failed'))],
      exit,
    });
    await shutdown('SIGINT');
    expect(exit).toHaveBeenCalledWith(1);
  });
});
