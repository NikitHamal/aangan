// Sets the theme before the first paint so there is no flash of the wrong colours.
(function () {
  var s = 'auto';
  try { s = JSON.parse(localStorage.getItem('aangan') || '{}').theme || s; } catch (e) {}
  document.documentElement.dataset.theme = s === 'dark' || (s === 'auto' && matchMedia('(prefers-color-scheme:dark)').matches) ? 'dark' : 'light';
})();
