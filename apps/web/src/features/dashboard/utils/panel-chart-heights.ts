/**
 * A panel bar chart's height by size, which its loading placeholder keeps too: `panel` for a panel's own chart,
 * `compact` for one under other content (a transaction's months, Recurring's header).
 */
export const PANEL_CHART_HEIGHTS = {panel: 'h-40 sm:h-44', compact: 'h-28'} as const;
export type PanelChartSize = keyof typeof PANEL_CHART_HEIGHTS;
