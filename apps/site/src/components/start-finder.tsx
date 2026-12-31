import {hydrateRoot} from 'react-dom/client';

import {BankFinder, type BankFinderProps} from './bank-finder';

const place = document.querySelector<HTMLElement>('[data-finder]')!;
hydrateRoot(place, <BankFinder {...(JSON.parse(place.dataset.finder!) as BankFinderProps)} />);
