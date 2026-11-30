import { MemoryProviderCache } from './provider-cache.js';

describe('MemoryProviderCache', () => {
  it('reuses values until they expire and shares in-flight loads', async () => {
    let now = 0;
    const cache = new MemoryProviderCache(() => now);
    const load = vi.fn(async () => 'value');

    await Promise.all([cache.getOrSet('k', 100, load), cache.getOrSet('k', 100, load)]);
    expect(load).toHaveBeenCalledTimes(1);

    now = 101;
    await cache.getOrSet('k', 100, load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('does not cache failures', async () => {
    const cache = new MemoryProviderCache();
    await expect(cache.getOrSet('k', 1000, () => Promise.reject(new Error('down')))).rejects.toThrow();
    await expect(cache.getOrSet('k', 1000, async () => 'ok')).resolves.toBe('ok');
  });

  it('invalidates by prefix', async () => {
    const cache = new MemoryProviderCache();
    const load = vi.fn(async () => 1);
    await cache.getOrSet('yalidine:a', 1000, load);
    cache.invalidate('yalidine:');
    await cache.getOrSet('yalidine:a', 1000, load);
    expect(load).toHaveBeenCalledTimes(2);
  });
});
