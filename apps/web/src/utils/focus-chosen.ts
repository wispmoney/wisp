export function focusChosen(event: Event) {
  event.preventDefault();
  const sheet = event.currentTarget as HTMLElement;
  const chosen = sheet.querySelector<HTMLElement>('[aria-checked="true"]:enabled');
  (chosen ?? sheet.querySelector<HTMLElement>('[role="radio"]:enabled'))?.focus();
}
