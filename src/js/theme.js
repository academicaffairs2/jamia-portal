/* Light or dark, decided before anything is drawn so the page never flashes the wrong one.
   This browser's own choice first, then whatever the device is set to. */
(function () {
  var t = ''; try { t = localStorage.getItem('JTM_THEME') || ''; } catch (e) {}
  if (t !== 'light' && t !== 'dark') t = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.setAttribute('data-bs-theme', t);
})();
