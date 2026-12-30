export function movingPart() {
  const element = document.createElement('div');
  element.className = 'contents';
  let focused: HTMLElement | null = null;
  return {
    element,
    standIn: (place: HTMLElement) => {
      place.append(element);
      focused?.focus({preventScroll: true});
      focused = null;
      return () => {
        focused = element.querySelector<HTMLElement>(':focus');
      };
    },
  };
}

export type MovingPart = ReturnType<typeof movingPart>;
