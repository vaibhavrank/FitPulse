import { ServerWaker } from '../src/api/waker';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

function setUp(answer: (url: string) => Promise<Response>) {
  const fetchMock = jest.fn(answer);
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  const waker = new ServerWaker(['http://api.test/health', 'http://scoring.test/health']);
  const reports: boolean[] = [];
  waker.onStarting = (starting) => reports.push(starting);
  return { waker, fetchMock, reports };
}

test('says that a server is starting only while its answer takes long', async () => {
  const { waker, fetchMock, reports } = setUp(
    (url) =>
      new Promise((resolve) =>
        setTimeout(() => resolve(new Response('ok')), url.includes('scoring') ? 60_000 : 100),
      ),
  );

  const woken = Promise.all([waker.wake(), waker.wake()]);
  await jest.advanceTimersByTimeAsync(3_000);
  expect(reports).toEqual([]);
  await jest.advanceTimersByTimeAsync(2_000);
  expect(reports).toEqual([true]);
  await jest.advanceTimersByTimeAsync(60_000);
  await woken;

  expect(reports).toEqual([true, false]);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test('being offline is not an error, and the next call tries again', async () => {
  const { waker, fetchMock, reports } = setUp(() => Promise.reject(new TypeError('offline')));

  await waker.wake();
  await waker.wake();

  expect(reports).toEqual([false, false]);
  expect(fetchMock).toHaveBeenCalledTimes(4);
});
