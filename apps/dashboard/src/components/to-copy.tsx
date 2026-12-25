"use client";

/**
 * @module ToCopy
 *
 * Text a person takes elsewhere as it stands (a command, an address, a piece
 * of configuration), whole, with the button that copies it.
 */

import { CopyButton } from '@/components/copy-button';

export function ToCopy({ text, label, name }: {
  text: string;
  /** What the text is, for whoever does not see where it stands: "For Cursor". */
  label: string;
  /** What the button copies: "the command". */
  name: string;
}) {
  return (
    // On a phone the button stands below: beside the text it took the room an address needs to stand whole
    <div className="flex items-start gap-2 rounded-lg border border-line bg-canvas py-2 pl-3 pr-2 max-sm:flex-col max-sm:gap-1">
      <pre className="min-w-0 max-w-full flex-1 whitespace-pre-wrap wrap-anywhere py-1.5 text-sm text-ink" aria-label={label}><code>{text}</code></pre>
      <CopyButton text={text} name={name} label="Copy" />
    </div>
  );
}
