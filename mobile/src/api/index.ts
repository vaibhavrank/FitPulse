import * as SecureStore from 'expo-secure-store';

import { API_URL, SCORING_URL } from '../config';
import { ApiClient, type TokenStorage } from './client';
import { FitPulseApi } from './fitpulse';
import { ServerWaker } from './waker';

const KEY = 'session';

const storage: TokenStorage = {
  async load() {
    const saved = await SecureStore.getItemAsync(KEY);
    return saved ? JSON.parse(saved) : null;
  },
  async save(tokens) {
    if (tokens) await SecureStore.setItemAsync(KEY, JSON.stringify(tokens));
    else await SecureStore.deleteItemAsync(KEY);
  },
};

export const api = new FitPulseApi(new ApiClient(API_URL, storage), API_URL, SCORING_URL);
export const servers = new ServerWaker([
  `${API_URL}/health`,
  `${SCORING_URL}/actuator/health/liveness`,
]);
