// Sets language, theme, and viewport shape on the landing page before first paint.
(function () {
  var h = document.documentElement;
  var l = 'en', d = 'light', m = 'auto';
  try {
    l = localStorage.getItem('aangan-front') === 'ne' ? 'ne' : 'en';
    var saved = JSON.parse(localStorage.getItem('aangan') || '{}');
    d = saved.theme === 'dark' ? 'dark' : 'light';
    m = saved.motion === 'off' ? 'off' : 'auto';
  } catch (e) {}
  h.lang = l;
  h.dataset.theme = d;
  h.dataset.motion = m;
  h.style.colorScheme = d;
  h.dataset.shape = innerWidth < 700 ? 'tall' : 'wide';
})();
