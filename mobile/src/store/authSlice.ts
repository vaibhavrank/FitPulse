import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import type { User } from '../types';

interface AuthState {
  /** False until the saved session has been read. */
  isReady: boolean;
  isAuthenticated: boolean;
  user: User | null;
}

const initialState: AuthState = { isReady: false, isAuthenticated: false, user: null };

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    signedIn(state, { payload }: PayloadAction<User>) {
      state.isReady = true;
      state.isAuthenticated = true;
      state.user = payload;
    },
    signedOut(state) {
      state.isReady = true;
      state.isAuthenticated = false;
      state.user = null;
    },
  },
});

export const { signedIn, signedOut } = authSlice.actions;
export default authSlice.reducer;
