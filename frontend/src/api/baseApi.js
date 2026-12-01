import { createApi } from '@reduxjs/toolkit/query/react';
import { baseQueryWithReauth } from './baseQuery.js';

// Root RTK Query API. Features add endpoints with baseApi.injectEndpoints().
export const baseApi = createApi({
  reducerPath: 'api',
  baseQuery: baseQueryWithReauth,
  tagTypes: [
    'Session',
    'Profile',
    'Addresses',
    'Staff',
    'Role',
    'AuditLog',
    'Category',
    'Brand',
    'Product',
    'Inventory',
    'Cart',
    'Order',
    'AdminOrder',
    'ShippingMethod',
    'Payment',
    'PaymentMethod',
    'Settings',
    'StoreIdentity',
    'Analytics',
  ],
  endpoints: () => ({}),
});
