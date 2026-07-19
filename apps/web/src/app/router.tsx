import { createBrowserRouter } from 'react-router';
import { Splash } from '../screens/Splash';
import { Categories } from '../screens/Categories';
import { Play } from '../screens/Play';
import { Settings } from '../screens/Settings';

/**
 * The full route table (G1). `/categories` and `/play/:categoryId` render
 * placeholder headings only — G2 and G3a each own their own screen file and
 * never need to touch this router to build out their screen.
 */
export const router = createBrowserRouter([
  { path: '/', element: <Splash /> },
  { path: '/categories', element: <Categories /> },
  { path: '/play/:categoryId', element: <Play /> },
  { path: '/settings', element: <Settings /> },
]);
