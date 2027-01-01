/** One of a few, each a tile wide enough for a thumb: what a form is about, chosen before what it asks. */
export function Choices({ legend, name, value, options, onChange }: { legend: string; name: string; value: string; options: ReadonlyArray<{ id: string; name: string }>; onChange: (id: string) => void }) {
  return (
    <fieldset>
      <legend className="mb-2 text-xs text-muted">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <label key={option.id} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-edge px-3 text-sm text-ink has-checked:border-accent has-checked:bg-fill @3xl/page:min-h-9">
            <input type="radio" name={name} value={option.id} checked={option.id === value} onChange={() => onChange(option.id)} className="accent-accent" />
            {option.name}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
