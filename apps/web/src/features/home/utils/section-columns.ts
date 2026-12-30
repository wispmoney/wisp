import type {HomeSectionKey} from './section-names';

type Columns = {main: HomeSectionKey[]; side: HomeSectionKey[]};

export const sectionColumns = (wide: boolean): Columns =>
  wide
    ? {main: ['latest'], side: ['categories', 'standsOut', 'coming']}
    : {main: ['categories', 'standsOut', 'coming', 'latest'], side: []};
