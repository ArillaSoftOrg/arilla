type Control = HTMLInputElement | HTMLSelectElement;

/**
 * `data-applied` holds the value the current result list was filtered by (only non-default values
 * carry it). A control showing anything else is a draft and loses the selected colours.
 */
export function syncDraftState(form: HTMLFormElement): void {
  for (const control of form.querySelectorAll<Control>("[data-applied]")) {
    control.toggleAttribute("data-draft", control.value !== control.dataset.applied);
  }
}
