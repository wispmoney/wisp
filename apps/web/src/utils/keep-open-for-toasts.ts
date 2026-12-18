export const keepOpenForToasts = (event: {
  target: EventTarget | null;
  preventDefault: () => void;
}) => {
  if (event.target instanceof Element && event.target.closest('[data-sonner-toaster]'))
    event.preventDefault();
};
