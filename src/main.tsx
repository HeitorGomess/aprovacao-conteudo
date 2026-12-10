import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/global.css';

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Elemento root não encontrado.');

// GitHub Pages cannot send the X-Frame-Options / frame-ancestors headers, so refuse to run
// inside a frame here: another site cannot show the login over a disguised page (clickjacking).
if (window.top !== window.self) {
  rootElement.textContent = 'Por segurança, o Space Social só pode ser aberto diretamente em spacesocial.com.br.';
} else {
  createRoot(rootElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}
