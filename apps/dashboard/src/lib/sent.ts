/**
 * @module sent
 *
 * What a form holds when it is sent.
 *
 * A field is read from the form itself, by its name, at the moment the form
 * is sent. It may have been filled without a word to the component that draws
 * it: by the browser before the page was ready, or by a tool that sets a
 * value without pressing a key. So no button waits for typing. It is off only
 * while its form is at work, or when the form shows what is saved already; a
 * field left empty, or too short, is answered by the browser, at the field,
 * in the person's own language; and what the server refuses is said by the
 * form.
 */

import type { FormEvent } from 'react';

/**
 * What the named field holds, as text ('' for one the form does not send).
 * Given the component's own setter, the component is told too, so what it
 * draws next is what was sent and not what it last heard.
 */
export type Held = (name: string, tell?: (value: string) => void) => string;

/** A required field that holds only spaces is empty: it is emptied, for the browser to say so at the field. A password is taken as written. */
function emptied(form: HTMLFormElement): boolean {
  let any = false;
  for (const field of form.elements) {
    if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) continue;
    if (!field.required || field.type === 'password' || field.value === '' || field.value.trim() !== '') continue;
    field.value = '';
    any = true;
  }
  return any;
}

/**
 * The way a form is sent, called from its `onSubmit` (`(e) => sent(e, save)`):
 * `handle` is given what each field holds now, and the form itself (to reset
 * it once what it held is saved).
 */
export function sent(e: FormEvent<HTMLFormElement>, handle: (held: Held, form: HTMLFormElement) => void | Promise<void>): void {
  e.preventDefault();
  const form = e.currentTarget;
  // A form that says its own reasons (noValidate) is left to say this one too
  if (!form.noValidate && emptied(form)) {
    form.reportValidity();
    return;
  }
  const data = new FormData(form);
  void handle((name, tell) => {
    const value = data.get(name);
    const text = typeof value === 'string' ? value : '';
    tell?.(text);
    return text;
  }, form);
}
