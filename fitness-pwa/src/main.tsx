import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.tsx'
import './index.css'
import { initDB } from './db'
import { applyTheme, getInitialTheme } from './domain/theme'

applyTheme(getInitialTheme());

// 首次建库或升级迁移完成后再挂载；日常冷启动走版本号快速通道（<2ms），无全表扫描阻塞。
await initDB();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(console.error));
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
