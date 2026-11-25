import { useEffect, useState } from "react";
import { isValidHex, PRESET_COLORS } from "../lib/format";
import { CheckIcon } from "./Icons";

interface Props {
  value: string;
  onChange: (color: string) => void;
}

export function ColorPicker({ value, onChange }: Props) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {PRESET_COLORS.map((c) => {
        const on = c.toLowerCase() === value.toLowerCase();
        return (
          <button
            key={c}
            type="button"
            onClick={() => onChange(c)}
            aria-label={`Color ${c}`}
            aria-pressed={on}
            className="focus-ring flex h-6 w-6 items-center justify-center rounded-full ring-offset-2 ring-offset-ink-50 dark:ring-offset-ink-900"
            style={{ backgroundColor: c, boxShadow: on ? `0 0 0 2px ${c}` : undefined }}
          >
            {on && <CheckIcon width={12} height={12} className="text-white" strokeWidth={3} />}
          </button>
        );
      })}
      <label className="ml-1 flex items-center gap-1.5">
        <input
          type="color"
          value={isValidHex(value) ? value : "#000000"}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          aria-label="Custom color"
          className="h-6 w-7 cursor-pointer rounded border-0 bg-transparent p-0"
        />
        <input
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (isValidHex(e.target.value)) onChange(e.target.value.toUpperCase());
          }}
          aria-label="Hex color"
          aria-invalid={!isValidHex(text)}
          maxLength={7}
          className={`input w-20 py-1 font-mono text-xs ${isValidHex(text) ? "" : "border-red-400! dark:border-red-500!"}`}
        />
      </label>
    </div>
  );
}
