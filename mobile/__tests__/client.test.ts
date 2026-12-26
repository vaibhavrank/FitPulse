import { ApiClient, type Tokens } from '../src/api/client';

const API = 'http://api.test';
const OLD: Tokens = { access_token: 'old', refresh_token: 'refresh-1' };
const NEW: Tokens = { access_token: 'new', refresh_token: 'refresh-2' };

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

async function setUp(answer: (url: string, token: string | null) => Response) {
  let saved: Tokens | null = OLD;
  const fetchMock = jest.fn(async (url: string, init: RequestInit) =>
    answer(url, new Headers(init.headers).get('Authorization')),
  );
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  const client = new ApiClient(API, {
    load: async () => saved,
    save: async (tokens) => {
      saved = tokens;
    },
  });
  client.onSessionEnded = jest.fn();
  await client.restoreSession();
  const refreshes = () => fetchMock.mock.calls.filter(([url]) => url.endsWith('/refresh')).length;
  return { client, refreshes, saved: () => saved };
}

test('requests that meet an expired token share one renewal', async () => {
  const { client, refreshes, saved } = await setUp((url, token) => {
    if (url.endsWith('/refresh')) return json(200, NEW);
    return token === 'Bearer new' ? json(200, 'ok') : json(401, { detail: 'Expired' });
  });

  const answers = await Promise.all([1, 2, 3].map((n) => client.request(`${API}/${n}`)));

  expect(answers).toEqual(['ok', 'ok', 'ok']);
  expect(refreshes()).toBe(1);
  expect(saved()).toEqual(NEW);
});

test('a refused renewal ends the session', async () => {
  const { client, saved } = await setUp(() => json(401, { detail: 'Expired' }));

  await expect(client.request(`${API}/x`)).rejects.toMatchObject({ status: 401 });

  expect(client.onSessionEnded).toHaveBeenCalledTimes(1);
  expect(saved()).toBeNull();
});

test('losing the connection during a renewal keeps the session', async () => {
  const { client, saved } = await setUp((url) => {
    if (url.endsWith('/refresh')) throw new TypeError('Network request failed');
    return json(401, { detail: 'Expired' });
  });

  await expect(client.request(`${API}/x`)).rejects.toMatchObject({ isOffline: true });

  expect(client.onSessionEnded).not.toHaveBeenCalled();
  expect(saved()).toEqual(OLD);
});

test('error messages from the server are readable', async () => {
  const { client } = await setUp(() =>
    json(422, { detail: [{ loc: ['body', 'email'], msg: 'not a valid address' }] }),
  );
  await expect(client.request(`${API}/x`)).rejects.toThrow('email: not a valid address');
});
