import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { APP_ENV, APP_NAME } from './lib/env';

document.documentElement.dataset.env = APP_ENV;               // CSS hook: [data-env="dev"]
document.title = APP_ENV === 'dev' ? `${APP_NAME} (DEV)` : APP_NAME;

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
