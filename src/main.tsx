/**
 * Agina POS - React Entry Point
 */

import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles/index.css';
import './i18n';
import { installBrowserApiFallbackIfNeeded } from './utils/browserApiFallback';

installBrowserApiFallbackIfNeeded();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
