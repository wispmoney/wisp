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
  var page = document.documentElement;
  page.style.background = paper;
  page.style.height = '100%';
  document.body.style.margin = '0';
  document.body.style.height = '100%';

  var screen = document.createElement('div');
  var place = 'display:table;box-sizing:border-box;width:100%;height:100%;padding:0 1.25rem';
  screen.setAttribute('style', place);
  var middle = document.createElement('div');
  middle.setAttribute('style', 'display:table-cell;vertical-align:middle');
  screen.appendChild(middle);
  var message = document.createElement('div');
  var look =
    'max-width:24rem;margin:0 auto;padding:2rem 0;text-align:center;font:100%/1.5 Arial,sans-serif;color:' +
    (dark ? '#b9adb4' : '#6c6167');
  message.setAttribute('style', look);
  middle.appendChild(message);

  var ink = 'color:' + (dark ? '#faf7f6' : '#211b1f');
  var lines = [
    [
      'h1',
      'This browser is too old for Wisp',
      'margin:0.75rem 0;font:500 1.6rem/1.15 Georgia,serif;letter-spacing:-0.02em;' + ink,
    ],
    [
      'p',
      'Wisp works in Chrome and Edge 111 or later, Firefox 128 or later, Safari 16.4 or later, and Samsung Internet 22 or later.',
      'margin:0 0 0.75rem',
    ],
    ['p', 'Update this browser, or use one of these.', 'margin:0;' + ink],
  ];
  for (var j = 0; j < lines.length; j++) {
    var line = document.createElement(lines[j][0]);
    line.setAttribute('style', lines[j][2]);
    line.appendChild(document.createTextNode(lines[j][1]));
    message.appendChild(line);
  }

  var opening = document.getElementById('opening');
  if (opening) opening.parentNode.removeChild(opening);
  var root = document.getElementById('root');
  root.parentNode.replaceChild(screen, root);

  var script = document.querySelector('script[src$="browser-check.js"]');
  if (!script) return;
  var symbol = document.createElement('img');
  symbol.src = script.src.replace(/[^/]*$/, dark ? 'mark-dark.svg' : 'mark-light.svg');
  symbol.alt = '';
  symbol.setAttribute('style', 'width:64px;height:64px');
  message.insertBefore(symbol, message.firstChild);
})();
