import '@fontsource-variable/geist';
import '@fontsource-variable/newsreader/opsz.css';

import '../assets/fonts/fonts.css';
import '../index.css';
import type {Preview} from './preview-window';

let opening: Promise<Preview> | undefined;

window.openPreview = () =>
  (opening ??= import('./start')
    .then(({start}) => start())
    .catch((error: unknown) => {
      opening = undefined;
      throw error;
    }));
