import type {Page} from '@playwright/test';

/** Records the path of every document the page's main frame requests from now on. */
export function documentRequests(page: Page) {
  const paths: string[] = [];
  page.on('request', (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
      paths.push(new URL(request.url()).pathname);
    }
  });
  return paths;
}
