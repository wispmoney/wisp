/** A toast's action (such as Undo) answers what happened in the dialog; it is not a click outside it. */
export const keepOpenForToasts = (event: {
  target: EventTarget | null;
  preventDefault: () => void;
}) => {
  if (event.target instanceof Element && event.target.closest('[data-sonner-toaster]'))
    event.preventDefault();
};
