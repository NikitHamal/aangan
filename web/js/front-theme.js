// Sets the front page's language, theme, and layout shape before the first paint.
(function () {
  var h = document.documentElement;
  var l = 'en', d = 'light';
  try {
    l = localStorage.getItem('aangan-front') === 'ne' ? 'ne' : 'en';
    d = JSON.parse(localStorage.getItem('aangan') || '{}').theme === 'dark' ? 'dark' : 'light';
  } catch (e) {}
  h.lang = l;
  h.dataset.theme = d;
  h.style.colorScheme = d;
  h.dataset.shape = innerWidth < 700 ? 'tall' : 'wide';
})();
