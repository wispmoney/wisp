export const PANEL_CHART_HEIGHTS = {panel: 'h-40 sm:h-44', compact: 'h-28'} as const;
export type PanelChartSize = keyof typeof PANEL_CHART_HEIGHTS;
