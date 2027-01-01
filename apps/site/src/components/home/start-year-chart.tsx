import {hydrateRoot} from 'react-dom/client';

import {YearChart, type YearChartProps} from './year-chart';

const place = document.querySelector<HTMLElement>('[data-year-chart]')!;
hydrateRoot(place, <YearChart {...(JSON.parse(place.dataset.yearChart!) as YearChartProps)} />);
