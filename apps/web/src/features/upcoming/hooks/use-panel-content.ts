import {lazyCode, useLazyCode} from '@/hooks/use-lazy-code';

const PANEL_CONTENT = lazyCode(() => import('../components/series-panel-content'));

export const preloadPanelContent = () => void PANEL_CONTENT.load();

export const usePanelContent = (open: boolean) => useLazyCode(PANEL_CONTENT, open);
