import {createContext} from 'react';

import type {Way} from '@/components/core/move-in';

export type PageStep = {way: Way | null};

export const PageStepContext = createContext<PageStep>({way: null});
