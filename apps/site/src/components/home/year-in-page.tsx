import {renderToString} from 'react-dom/server';

import {YearChart, type YearChartProps} from './year-chart';

export const yearChartHtml = (props: YearChartProps) => renderToString(<YearChart {...props} />);
