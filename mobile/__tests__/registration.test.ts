import { PhoneRegistration } from '../src/push/registration';

function setUp(token: string | null = 'phone-1') {
  const calls: string[] = [];
  const api = {
    registerPhone: jest.fn(async (value: string) => void calls.push(`register ${value}`)),
    unregisterPhone: jest.fn(async (value: string) => void calls.push(`unregister ${value}`)),
  };
  return { api, calls, phone: new PhoneRegistration(api, async () => token) };
}

beforeEach(() => jest.spyOn(console, 'warn').mockImplementation(() => {}));

test('registers once for each user who signs in', async () => {
  const { calls, phone } = setUp();

  await Promise.all([phone.register('asha'), phone.register('asha')]);
  await phone.register('asha');
  await phone.unregister();
  await phone.register('ravi');

  expect(calls).toEqual(['register phone-1', 'unregister phone-1', 'register phone-1']);
});

test('tries again after losing the connection', async () => {
  const { api, calls, phone } = setUp();
  api.registerPhone.mockRejectedValueOnce(new Error('offline'));

  await phone.register('asha');
  await phone.register('asha');

  expect(calls).toEqual(['register phone-1']);
});

test('signing out waits for a registration that is still running', async () => {
  const { calls, phone } = setUp();

  void phone.register('asha');
  await phone.unregister();

  expect(calls).toEqual(['register phone-1', 'unregister phone-1']);
});

test('signing out works offline and without permission for alerts', async () => {
  const offline = setUp();
  await offline.phone.register('asha');
  offline.api.unregisterPhone.mockRejectedValueOnce(new Error('offline'));
  await expect(offline.phone.unregister()).resolves.toBeUndefined();

  const refused = setUp(null);
  await refused.phone.register('asha');
  await refused.phone.unregister();
  expect(refused.calls).toEqual([]);
});
