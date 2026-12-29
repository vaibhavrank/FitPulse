import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import type { SyncOutcome } from '../sync/syncQueue';

interface SyncState {
  isSyncing: boolean;
  lastOutcome: SyncOutcome | null;
  /** Goes up when saved workouts change, so that screens read them again. */
  revision: number;
  /** User whose earlier workouts have been loaded from the server. */
  restoredFor: string | null;
  restoreFailed: boolean;
}

const initialState: SyncState = {
  isSyncing: false,
  lastOutcome: null,
  revision: 0,
  restoredFor: null,
  restoreFailed: false,
};

const syncSlice = createSlice({
  name: 'sync',
  initialState,
  reducers: {
    workoutsChanged(state) {
      state.revision += 1;
    },
    syncStarted(state) {
      state.isSyncing = true;
    },
    syncFinished(state, { payload }: PayloadAction<SyncOutcome>) {
      state.isSyncing = false;
      state.lastOutcome = payload;
      state.revision += 1;
    },
    historyRestored(state, { payload }: PayloadAction<string>) {
      state.restoredFor = payload;
      state.restoreFailed = false;
      state.revision += 1;
    },
    historyNotRestored(state) {
      state.restoreFailed = true;
    },
  },
});

export const { workoutsChanged, syncStarted, syncFinished, historyRestored, historyNotRestored } =
  syncSlice.actions;
export default syncSlice.reducer;
