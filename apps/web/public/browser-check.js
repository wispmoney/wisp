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

  var message = document.createElement('div');
  message.setAttribute(
    'style',
    'max-width:32em;margin:3em auto;padding:0 1em;font:16px/1.5 sans-serif;color:#111;background:#fff'
  );
  var lines = [
    ['h1', 'This browser is too old for Wisp'],
    [
      'p',
      'Supported browsers are Chrome and Edge 111 or later, Firefox 128 or later, Safari 16.4 or later, and Samsung Internet 22 or later.',
    ],
    ['p', 'Update this browser, or switch to one of these.'],
  ];
  for (var j = 0; j < lines.length; j++) {
    var line = document.createElement(lines[j][0]);
    line.appendChild(document.createTextNode(lines[j][1]));
    message.appendChild(line);
  }

  var root = document.getElementById('root');
  root.parentNode.replaceChild(message, root);
})();
