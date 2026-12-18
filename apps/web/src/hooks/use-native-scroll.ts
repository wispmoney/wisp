import {createContext, useContext} from 'react';

/** In a vaul drawer only native scrolling tells a scroll from the swipe that closes it. */
export const NativeScrollContext = createContext(false);

export const useNativeScroll = () => useContext(NativeScrollContext);
