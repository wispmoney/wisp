import type {APIRoute} from 'astro';

import appContact from '../../../../web/public/.well-known/security.txt?raw';

export const GET: APIRoute = ({site, url}) =>
  new Response(appContact.replace(/^Canonical: .*$/m, `Canonical: ${new URL(url.pathname, site)}`));
