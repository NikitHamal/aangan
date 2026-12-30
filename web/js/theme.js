// Sets the theme before the first paint so there is no flash of the wrong colours.
(function () {
  var s = 'auto', m = 'auto';
  try {
    var saved = JSON.parse(localStorage.getItem('aangan') || '{}');
    s = saved.theme || s;
    m = saved.motion || m;
  } catch (e) {}
  document.documentElement.dataset.theme = s === 'dark' || (s === 'auto' && matchMedia('(prefers-color-scheme:dark)').matches) ? 'dark' : 'light';
  document.documentElement.dataset.motion = m === 'off' ? 'off' : 'auto';
})();
