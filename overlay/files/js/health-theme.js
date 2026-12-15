// Health's appearance, applied before the page paints (a classic script in the head, so there is no flash): the
// visitor's own choice from the Light/Dark switch (localStorage "sovereign-health.appearance": "light" or "dark",
// named on the privacy page), else the device's setting. Sets data-theme on the root; the stylesheets in assets/dark/ do the
// rest. Nothing is sent. Kept by cl-1.health.site@dinis.
(function () {
  var key = 'sovereign-health.appearance', mode = null;
  try { mode = window.localStorage.getItem(key); } catch (e) { mode = null; }
  if (mode !== 'light' && mode !== 'dark') {
    mode = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  document.documentElement.setAttribute('data-theme', mode);
}());
