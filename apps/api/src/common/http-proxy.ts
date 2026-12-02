import http from 'node:http';
import net from 'node:net';
import { Logger } from '@nestjs/common';

type SetGlobalProxy = (env: NodeJS.ProcessEnv) => () => void;
export type ProxyProbe = (proxyUrl: string) => Promise<boolean>;

export interface EnvProxyOptions {
  /** How often to check whether the proxy is still reachable; 0 checks only once. */
  checkEveryMs?: number;
  probe?: ProxyProbe;
}

export interface EnvProxyHandle {
  /** Whether outgoing requests currently go through the proxy. */
  readonly active: boolean;
  /** Runs one reachability check now and switches if needed. */
  refresh(): Promise<void>;
  stop(): void;
}

/** True when a TCP connection to the proxy opens within the timeout. */
export function probeProxy(proxyUrl: string, timeoutMs = 1500): Promise<boolean> {
  let url: URL;
  try {
    url = new URL(proxyUrl);
  } catch {
    return Promise.resolve(false);
  }
  const port = Number(url.port) || (url.protocol === 'https:' ? 443 : 80);
  return new Promise((resolve) => {
    const socket = net.connect({ host: url.hostname, port });
    const done = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

/**
 * Sends outgoing requests (carrier and ad platform APIs) through HTTPS_PROXY / HTTP_PROXY
 * when the environment or an .env file sets one, e.g. on a network that only
 * reaches the internet through a proxy. The proxy is used only while it can
 * be reached: on a network without it, requests go out directly, and the
 * service switches by itself when the machine changes network.
 * Call after the config module has loaded the .env files.
 */
export async function applyEnvProxy(
  env: NodeJS.ProcessEnv = process.env,
  { checkEveryMs = 30_000, probe = probeProxy }: EnvProxyOptions = {},
): Promise<EnvProxyHandle> {
  let active = false;
  let restore: (() => void) | null = null;
  let timer: NodeJS.Timeout | null = null;
  const handle: EnvProxyHandle = {
    get active() {
      return active;
    },
    refresh: async () => undefined,
    stop: () => undefined,
  };

  const proxy = env.HTTPS_PROXY || env.https_proxy || env.HTTP_PROXY || env.http_proxy;
  if (!proxy) return handle;
  const logger = new Logger('HttpProxy');
  const setGlobalProxyFromEnv = (http as unknown as { setGlobalProxyFromEnv?: SetGlobalProxy }).setGlobalProxyFromEnv;
  if (!setGlobalProxyFromEnv) {
    logger.warn('A proxy is configured but this Node version cannot apply it (needs Node 24.5+).');
    return handle;
  }
  // Local services (API <-> shipping) never go through the proxy.
  const noProxy = env.NO_PROXY || env.no_proxy || 'localhost,127.0.0.1,::1';
  const shown = safeProxyLabel(proxy);

  handle.refresh = async () => {
    const reachable = await probe(proxy);
    if (reachable && !active) {
      restore = setGlobalProxyFromEnv({ ...env, NO_PROXY: noProxy, no_proxy: noProxy });
      active = true;
      logger.log(`Outgoing requests use the proxy ${shown} (except ${noProxy}).`);
    } else if (!reachable && active) {
      restore?.();
      restore = null;
      active = false;
      logger.warn(`Proxy ${shown} is no longer reachable; outgoing requests go out directly.`);
    } else if (!reachable && timer === null) {
      logger.log(`Proxy ${shown} is not reachable on this network; outgoing requests go out directly.`);
    }
  };
  handle.stop = () => {
    if (timer) clearInterval(timer);
    timer = null;
  };

  await handle.refresh();
  if (checkEveryMs > 0) {
    timer = setInterval(() => void handle.refresh().catch(() => undefined), checkEveryMs);
    // Never keeps the process alive on its own.
    timer.unref();
  }
  return handle;
}

/** host:port only, so a proxy password never reaches the logs. */
function safeProxyLabel(proxy: string): string {
  try {
    return new URL(proxy).host;
  } catch {
    return '(invalid address)';
  }
}
