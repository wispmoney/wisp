import {renderToString} from 'react-dom/server';

import {BankFinder, type BankFinderProps} from './bank-finder';

export const finderHtml = (props: BankFinderProps) => renderToString(<BankFinder {...props} />);
