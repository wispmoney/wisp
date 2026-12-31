const OF_THE_KEYBOARD = 229;

// WebKit: ends the composing before the key that ends it, which only its keyCode still tells.
export const isComposing = ({isComposing, keyCode}: KeyboardEvent) =>
  isComposing || keyCode === OF_THE_KEYBOARD;
