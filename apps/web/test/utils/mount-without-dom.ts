import {type ReactNode, act} from 'react';
import {type Container, createRoot} from 'react-dom/client';
import {vi} from 'vitest';

const listens = {addEventListener: () => undefined};

export async function mountWithoutDom(element: ReactNode) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('window', {HTMLIFrameElement: class {}});
  const container = {
    ...listens,
    nodeType: 1,
    nodeName: 'DIV',
    tagName: 'DIV',
    namespaceURI: 'http://www.w3.org/1999/xhtml',
    ownerDocument: {...listens, nodeType: 9},
  };
  const root = createRoot(container as unknown as Container);
  await act(async () => root.render(element));
  return {
    rerender: (next: ReactNode) => act(async () => root.render(next)),
    unmount: () => act(async () => root.unmount()),
  };
}
