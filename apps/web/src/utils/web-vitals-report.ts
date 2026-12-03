import type {WebVitalMetric, WebVitalSample, WebVitalsReport} from '@wisp/contracts';
import {type Metric, onCLS, onINP, onLCP, onTTFB} from 'web-vitals';

/**
 * Collects this page load's Core Web Vitals and hands them to `send` as one report each time the page is hidden, which
 * is when the library settles CLS, INP and LCP. A page shown again from the back-forward cache reports anew.
 */
export function reportWebVitals(route: string, send: (report: WebVitalsReport) => void) {
  const latest = new Map<WebVitalMetric, number>();
  const keep = ({name, value}: Metric) => latest.set(name as WebVitalMetric, value);
  onLCP(keep);
  onINP(keep);
  onCLS(keep);
  onTTFB(keep);

  // Added after the library's own listeners, so the values it settles on hiding are already kept.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden' || latest.size === 0) return;
    const samples: WebVitalSample[] = [...latest].map(([metric, value]) => ({metric, value}));
    latest.clear();
    send({route, samples});
  });
}
