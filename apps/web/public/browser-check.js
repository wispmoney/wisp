(function () {
  var css = window.CSS;
  // Tailwind: v4's colours and opacity steps use color-mix(), and its shadows, rings and gradients use @property rules.
  if (
    css &&
    typeof css.supports === 'function' &&
    css.supports('color', 'color-mix(in srgb, red, blue)') &&
    typeof css.registerProperty === 'function'
  ) {
    return;
  }

  var styles = document.querySelectorAll('link[rel="stylesheet"], style');
  for (var i = 0; i < styles.length; i++) styles[i].parentNode.removeChild(styles[i]);

  var dark = !!window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  var paper = dark ? '#0d0c0d' : '#fffdfc';
  document.documentElement.style.background = paper;

  var message = document.createElement('div');
  var look =
    'max-width:24rem;margin:0 auto;padding:18vh 1.25rem 2rem;text-align:center;font:16px/1.5 Arial,sans-serif;background:' +
    paper +
    ';color:' +
    (dark ? '#b9adb4' : '#6c6167');
  message.setAttribute('style', look);

  var ink = 'color:' + (dark ? '#faf7f6' : '#211b1f');
  var lines = [
    [
      'h1',
      'This browser is too old for Wisp',
      'margin:12px 0;font:500 1.6rem/1.15 Georgia,serif;letter-spacing:-0.02em;' + ink,
    ],
    [
      'p',
      'Supported browsers are Chrome and Edge 111 or later, Firefox 128 or later, Safari 16.4 or later, and Samsung Internet 22 or later.',
      'margin:0 0 12px',
    ],
    ['p', 'Update this browser, or switch to one of these.', 'margin:0;' + ink],
  ];
  for (var j = 0; j < lines.length; j++) {
    var line = document.createElement(lines[j][0]);
    line.setAttribute('style', lines[j][2]);
    line.appendChild(document.createTextNode(lines[j][1]));
    message.appendChild(line);
  }

  var root = document.getElementById('root');
  root.parentNode.replaceChild(message, root);

  var script = document.querySelector('script[src$="browser-check.js"]');
  if (!script) return;
  var symbol = document.createElement('img');
  symbol.src = script.src.replace(/[^/]*$/, dark ? 'mark-dark.svg' : 'mark-light.svg');
  symbol.alt = '';
  symbol.setAttribute('style', 'width:64px;height:64px');
  message.insertBefore(symbol, message.firstChild);
})();
