import Constants from 'expo-constants';

const extra = Constants.expoConfig?.extra as { apiUrl: string; scoringUrl: string };

export const API_URL = extra.apiUrl;
export const SCORING_URL = extra.scoringUrl;
