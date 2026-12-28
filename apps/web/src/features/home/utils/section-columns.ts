import type {HomeSectionKey} from './section-names';

type Columns = {main: HomeSectionKey[]; side: HomeSectionKey[]};

export const sectionColumns = (wide: boolean): Columns =>
  wide
    ? {main: ['needs', 'latest'], side: ['categories', 'standsOut', 'coming']}
    : {main: ['categories', 'needs', 'standsOut', 'coming', 'latest'], side: []};
