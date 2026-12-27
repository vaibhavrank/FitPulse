import Constants from 'expo-constants';

const extra = Constants.expoConfig?.extra as {
  apiUrl: string;
  scoringUrl: string;
  pushEnabled: boolean;
};

export const API_URL = extra.apiUrl;
export const SCORING_URL = extra.scoringUrl;
export const PUSH_ENABLED = extra.pushEnabled;
