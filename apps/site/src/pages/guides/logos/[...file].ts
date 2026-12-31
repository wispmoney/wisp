import type {APIRoute} from 'astro';

import {SHOWN_LOGOS, readLogo} from '../../../banks/finder-data';

export const getStaticPaths = () => SHOWN_LOGOS.map((file) => ({params: {file}}));

export const GET: APIRoute<never, {file: string}> = ({params}) =>
  new Response(new Uint8Array(readLogo(params.file)));
