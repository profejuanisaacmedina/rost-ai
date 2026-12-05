import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';
import { vigilarVersion } from './lib/version';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
vigilarVersion();
