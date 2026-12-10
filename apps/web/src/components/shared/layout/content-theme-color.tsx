import {useEffect} from 'react';

/**
 * While the signed-in app is open, a phone's status bar takes the content colour its page has there; signed-out pages
 * keep index.html's. A browser takes the first theme-color tag whose media matches, so this one goes ahead of those,
 * and follows the theme class on `html`.
 */
export function ContentThemeColor() {
  useEffect(() => {
    const root = document.documentElement;
    const tag = document.createElement('meta');
    tag.name = 'theme-color';
    tag.media = '(width < 48rem)';
    const follow = () => {
      tag.content = getComputedStyle(root).getPropertyValue('--color-content').trim();
    };
    follow();
    document.head.insertBefore(tag, document.head.querySelector('meta[name="theme-color"]'));
    const observer = new MutationObserver(follow);
    observer.observe(root, {attributes: true, attributeFilter: ['class']});
    return () => {
      observer.disconnect();
      tag.remove();
    };
  }, []);
  return null;
}
