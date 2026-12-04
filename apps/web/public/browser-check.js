// Runs before the app in every browser, so it is a classic script in ES5 (eslint.config.js parses it as such): a
// browser below the supported minimum must still be able to read it.
(function () {
  var css = window.CSS;
  // Each feature is one the app's styling (Tailwind CSS 4) relies on, and together they mark the minimum in
  // package.json's browserslist. color-mix(), which Tailwind's colours and opacity steps use, arrived in Chrome and
  // Edge 111 and Samsung Internet 22. CSS.registerProperty, which shipped with the @property rules Tailwind's
  // shadows, rings and gradients need, arrived in Firefox 128 and Safari 16.4.
  if (
    css &&
    typeof css.supports === 'function' &&
    css.supports('color', 'color-mix(in srgb, red, blue)') &&
    typeof css.registerProperty === 'function'
  ) {
    return;
  }

  // The app's styles would half-apply to the message.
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

  // The app starts only when it finds #root (src/main.tsx), so replacing it keeps the app from running.
  var root = document.getElementById('root');
  root.parentNode.replaceChild(message, root);
})();
