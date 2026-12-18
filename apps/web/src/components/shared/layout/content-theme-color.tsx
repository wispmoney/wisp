import {useEffect} from 'react';

// https://html.spec.whatwg.org/multipage/semantics.html#meta-theme-color: the first theme-color tag whose media matches
// wins.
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
