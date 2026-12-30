// Sets language, theme, and viewport shape on the landing page before first paint.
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
  if (document.currentScript.hasAttribute('data-plain')) return;
  // The first picture is asked for before anything else, in the language, shape and theme that will be shown.
  var p = document.createElement('link');
  p.rel = 'preload'; p.as = 'image'; p.setAttribute('fetchpriority', 'high');
  p.href = 'art/plates/lesson-' + l + (innerWidth < 700 ? '-tall-' : '-') + d + '.webp';
  document.head.appendChild(p);
})();
