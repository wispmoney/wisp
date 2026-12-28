(function () {
  var root = document.documentElement;
  var isDark = !!window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  root.className = isDark ? 'dark' : 'light';
  try {
    var chosen = localStorage.getItem('vite-ui-theme');
    if (chosen === 'light' || chosen === 'dark') root.className = chosen;
  } catch {
    return;
  }
})();
