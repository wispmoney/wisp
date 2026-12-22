import {useLocation, useNavigate} from '@tanstack/react-router';
import {useEffect, useRef} from 'react';

import {useAddData} from './use-add-data';

declare module '@tanstack/react-router' {
  interface HistoryState {
    importAsked?: boolean;
  }
}

export function useAskedImport({isHomeSettled}: {isHomeSettled: boolean}) {
  const isAsked = useLocation({select: ({state}) => state.importAsked === true});
  const href = useLocation({select: (location) => location.href});
  const askedAt = useRef(isAsked ? href : null);
  const navigate = useNavigate();
  const {importOn, importSettled, sheetOpen, openImportFromAddress} = useAddData();

  useEffect(() => {
    if (!isAsked) return;
    void navigate({
      to: '.',
      search: true,
      state: ({importAsked: _asked, ...rest}) => rest,
      replace: true,
      resetScroll: false,
    });
  }, [isAsked, navigate]);

  useEffect(() => {
    const hasMovedPast = askedAt.current !== href || sheetOpen;
    if (!hasMovedPast && !(importSettled && isHomeSettled)) return;
    askedAt.current = null;
    if (!hasMovedPast && importOn) openImportFromAddress();
  }, [href, importOn, importSettled, isHomeSettled, openImportFromAddress, sheetOpen]);
}
