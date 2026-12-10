import {createContext, useContext} from 'react';

/**
 * True inside a sheet that keeps the browser's own scrolling: in a vaul drawer only native scrolling tells a scroll
 * from the swipe that closes it.
 */
export const NativeScrollContext = createContext(false);

export const useNativeScroll = () => useContext(NativeScrollContext);
