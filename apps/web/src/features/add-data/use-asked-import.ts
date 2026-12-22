import {useLocation, useNavigate} from '@tanstack/react-router';
import {useEffect} from 'react';

import {useAddData} from './use-add-data';

declare module '@tanstack/react-router' {
  interface HistoryState {
    importAsked?: boolean;
  }
}

export function useAskedImport({isHomeSettled}: {isHomeSettled: boolean}) {
  const isAsked = useLocation({select: ({state}) => state.importAsked === true});
  const navigate = useNavigate();
  const {importOn, importSettled, openImport} = useAddData();
  const isReady = isAsked && importSettled && isHomeSettled;

  useEffect(() => {
    if (!isReady) return;
    void navigate({
      to: '.',
      search: true,
      state: ({importAsked: _asked, ...rest}) => rest,
      replace: true,
      resetScroll: false,
    });
    if (importOn) openImport();
  }, [importOn, isReady, navigate, openImport]);
}
