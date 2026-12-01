import { combineReducers, configureStore } from '@reduxjs/toolkit';
import { baseApi } from '../api/baseApi.js';
import authSlice from '../features/auth/authSlice.js';
import { loadBag, persistBag } from '../features/cart/bagStorage.js';
import cartSlice from '../features/cart/cartSlice.js';

const rootReducer = combineReducers({
  [baseApi.reducerPath]: baseApi.reducer,
  [authSlice.reducerPath]: authSlice.reducer,
  [cartSlice.reducerPath]: cartSlice.reducer,
});

/** Factory so tests can create isolated stores with preloaded state. */
export function createStore(preloadedState) {
  return configureStore({
    reducer: rootReducer,
    preloadedState,
    middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(baseApi.middleware),
  });
}

// The app's store keeps the guest bag across reloads; test stores (createStore) do not.
export const store = createStore({ cart: { lines: loadBag(), isOpen: false } });
persistBag(store);
