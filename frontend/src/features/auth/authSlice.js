import { createSlice } from '@reduxjs/toolkit';

/**
 * Client view of the server session (ADR-013). Tokens live only in httpOnly cookies, so
 * JavaScript never sees them; this slice holds just the user the API last confirmed.
 * - 'unknown': not checked yet (first load) → GET /auth/session decides
 * - 'authenticated': the API accepted the session cookie
 * - 'anonymous': no valid session (and refresh failed or was not possible)
 * Only real API responses change it (login, /auth/session, refresh, logout).
 */
const initialState = { status: 'unknown', user: null };

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    sessionStarted(state, action) {
      state.status = 'authenticated';
      state.user = action.payload;
    },
    userUpdated(state, action) {
      if (state.user) state.user = { ...state.user, ...action.payload };
    },
    sessionEnded: () => ({ status: 'anonymous', user: null }),
  },
  selectors: {
    selectAuthStatus: (state) => state.status,
    selectCurrentUser: (state) => state.user,
  },
});

export const { sessionStarted, userUpdated, sessionEnded } = authSlice.actions;
export const { selectAuthStatus, selectCurrentUser } = authSlice.selectors;
export default authSlice;
