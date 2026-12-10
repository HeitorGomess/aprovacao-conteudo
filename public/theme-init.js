// Applies the saved theme before the app loads, to avoid a flash of the wrong theme.
// Kept as a file (not an inline script) so the Content Security Policy can forbid inline scripts.
(() => {
  const root = document.documentElement;
  try {
    const preference = localStorage.getItem('your-space:theme');
    if (preference === 'dark' || preference === 'light') root.dataset.theme = preference;
    else if (preference === 'system') root.removeAttribute('data-theme');
    else root.dataset.theme = 'light';
  } catch (error) {
    console.error('Não foi possível ler a preferência de tema salva.', error);
    root.dataset.theme = 'light';
  }
})();
