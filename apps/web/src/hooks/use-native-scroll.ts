import {createContext, useContext} from 'react';

// Vaul: only native scrolling tells a scroll from the swipe that closes a drawer.
export const NativeScrollContext = createContext(false);

export const useNativeScroll = () => useContext(NativeScrollContext);
