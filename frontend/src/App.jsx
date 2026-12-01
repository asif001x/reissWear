import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import AppProviders from './app/AppProviders.jsx';
import { routes } from './app/routes.jsx';
import { store } from './app/store.js';

const router = createBrowserRouter(routes);

export default function App() {
  return (
    <AppProviders store={store}>
      <RouterProvider router={router} />
    </AppProviders>
  );
}
