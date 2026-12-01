import { createContext, useContext } from 'react';

export const NoticesContext = createContext(() => {});

/** `notify({ tone?: 'success' | 'error' | 'info', message })` (NoticesProvider in AdminLayout). */
export const useNotify = () => useContext(NoticesContext);
