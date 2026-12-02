import http from 'node:http';
import net from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyEnvProxy, probeProxy } from './http-proxy.js';

// Typed loosely: the installed @types/node predates this Node 24 API.
const httpModule = http as unknown as { setGlobalProxyFromEnv: (env: NodeJS.ProcessEnv) => () => void };
const PROXY = { HTTPS_PROXY: 'http://proxy.test:8080' };
const once = { checkEveryMs: 0 };

describe('applyEnvProxy', () => {
  afterEach(() => vi.restoreAllMocks());

  it('does nothing without a proxy setting', async () => {
    const spy = vi.spyOn(httpModule, 'setGlobalProxyFromEnv');
    const probe = vi.fn();
    expect((await applyEnvProxy({}, { ...once, probe })).active).toBe(false);
    expect(probe).not.toHaveBeenCalled();
    expect(spy).not.toHaveBeenCalled();
  });

  it('applies a reachable proxy and always keeps local services direct', async () => {
    const spy = vi.spyOn(httpModule, 'setGlobalProxyFromEnv').mockReturnValue(() => undefined);
    const handle = await applyEnvProxy(PROXY, { ...once, probe: async () => true });
    expect(handle.active).toBe(true);
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ HTTPS_PROXY: 'http://proxy.test:8080', NO_PROXY: 'localhost,127.0.0.1,::1' }),
    );
  });

  it('keeps a NO_PROXY list given by the environment', async () => {
    const spy = vi.spyOn(httpModule, 'setGlobalProxyFromEnv').mockReturnValue(() => undefined);
    await applyEnvProxy({ ...PROXY, NO_PROXY: 'localhost,api' }, { ...once, probe: async () => true });
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ NO_PROXY: 'localhost,api' }));
  });

  it('goes out directly when the proxy is not reachable (another network)', async () => {
    const spy = vi.spyOn(httpModule, 'setGlobalProxyFromEnv');
    const handle = await applyEnvProxy(PROXY, { ...once, probe: async () => false });
    expect(handle.active).toBe(false);
    expect(spy).not.toHaveBeenCalled();
  });

  it('switches when the network changes', async () => {
    const restore = vi.fn();
    const spy = vi.spyOn(httpModule, 'setGlobalProxyFromEnv').mockReturnValue(restore);
    let reachable = false;
    const handle = await applyEnvProxy(PROXY, { ...once, probe: async () => reachable });
    expect(handle.active).toBe(false);

    reachable = true;
    await handle.refresh();
    expect(handle.active).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);

    reachable = false;
    await handle.refresh();
    expect(handle.active).toBe(false);
    expect(restore).toHaveBeenCalledTimes(1);
  });
});

describe('probeProxy', () => {
  it('sees an open port as reachable and a closed one as not', async () => {
    const server = net.createServer().listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const { port } = server.address() as net.AddressInfo;
    expect(await probeProxy(`http://127.0.0.1:${port}`)).toBe(true);
    await new Promise((resolve) => server.close(resolve));
    expect(await probeProxy(`http://127.0.0.1:${port}`, 500)).toBe(false);
  });

  it('rejects an invalid address', async () => {
    expect(await probeProxy('not a url')).toBe(false);
  });
});
