import { CarrierHttpClient } from './carrier-http.client.js';
import {
  CarrierAuthError,
  CarrierRequestError,
  CarrierUnavailableError,
} from './carrier-errors.js';

function client(responses: Array<() => Response>, calls: Request[] = []) {
  const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push(new Request(url, init));
    const next = responses.shift();
    if (!next) throw new Error('no more responses');
    return next();
  });
  return new CarrierHttpClient({
    carrierCode: 'test',
    baseUrl: 'https://carrier.example/v1/',
    headers: { 'X-API-TOKEN': 'secret' },
    timeoutMs: 1000,
    fetchImpl: fetchImpl as unknown as typeof fetch,
  });
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) => () =>
  new Response(JSON.stringify(body), { status, headers });

describe('CarrierHttpClient', () => {
  it('builds URLs, sends auth headers and parses JSON', async () => {
    const calls: Request[] = [];
    const http = client([json(200, { ok: true })], calls);
    const response = await http.get('/parcels', { query: { tracking: ['A', 'B'], page: 1, x: null } });
    expect(response.data).toEqual({ ok: true });
    expect(calls[0].url).toBe('https://carrier.example/v1/parcels?tracking=A&tracking=B&page=1');
    expect(calls[0].headers.get('x-api-token')).toBe('secret');
  });

  it('maps auth and validation errors', async () => {
    await expect(client([json(401, { message: 'bad key' })]).get('me')).rejects.toBeInstanceOf(
      CarrierAuthError,
    );
    const error = await client([json(422, { message: 'bad commune' })])
      .post('parcels', { body: {} })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CarrierRequestError);
    expect((error as CarrierRequestError).message).toContain('bad commune');
  });

  it('reads nested carrier error messages', async () => {
    const error = await client([
      json(401, { error: { message: 'Your account is disabled and cannot create new parcels', code: 401 } }),
    ])
      .post('parcels', { body: [] })
      .catch((e: unknown) => e);
    expect((error as Error).message).toBe(
      'POST parcels -> HTTP 401: Your account is disabled and cannot create new parcels',
    );
  });

  it('retries GET on 429 using Retry-After', async () => {
    const http = client([json(429, {}, { 'retry-after': '0' }), json(200, { ok: 1 })]);
    await expect(http.get('fees')).resolves.toMatchObject({ data: { ok: 1 } });
  });

  it('never retries POST (not idempotent)', async () => {
    const calls: Request[] = [];
    const http = client([json(503, {}), json(200, {})], calls);
    await expect(http.post('parcels', { body: [] })).rejects.toBeInstanceOf(CarrierUnavailableError);
    expect(calls).toHaveLength(1);
  });

  it('sends form bodies', async () => {
    const calls: Request[] = [];
    await client([json(200, {})], calls).post('create', { body: { a: 1, b: null }, form: true });
    expect(await calls[0].text()).toBe('a=1');
  });
});
