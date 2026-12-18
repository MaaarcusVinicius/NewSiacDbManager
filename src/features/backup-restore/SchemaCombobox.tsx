import {
  useId,
  useMemo,
  useState,
  type KeyboardEvent,
} from "react";
import { ChevronDown } from "lucide-react";

interface SchemaComboboxProps {
  id: string;
  value: string;
  options: string[];
  disabled?: boolean;
  describedBy?: string;
  onChange: (value: string) => void;
}

/**
 * Editable combobox for the dump source schema: accepts a schema name that is
 * not in the connection's list while still offering the current schemas.
 */
export function SchemaCombobox({
  id,
  value,
  options,
  disabled = false,
  describedBy,
  onChange,
}: SchemaComboboxProps) {
  const listboxId = useId();
  const optionIdPrefix = useId();
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);

  const filteredOptions = useMemo(() => {
    const query = value.trim().toUpperCase();
    if (!query) return options;
    return options.filter((schema) => schema.toUpperCase().includes(query));
  }, [options, value]);

  function closeList() {
    setOpen(false);
    setHighlightedIndex(-1);
  }

  function selectSchema(schema: string) {
    onChange(schema.toUpperCase());
    closeList();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        setHighlightedIndex(filteredOptions.length > 0 ? 0 : -1);
        return;
      }
      if (filteredOptions.length === 0) return;
      setHighlightedIndex((current) => (current + 1) % filteredOptions.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        setHighlightedIndex(
          filteredOptions.length > 0 ? filteredOptions.length - 1 : -1,
        );
        return;
      }
      if (filteredOptions.length === 0) return;
      setHighlightedIndex((current) =>
        current <= 0 ? filteredOptions.length - 1 : current - 1,
      );
    } else if (event.key === "Enter") {
      if (open && highlightedIndex >= 0 && filteredOptions[highlightedIndex]) {
        event.preventDefault();
        selectSchema(filteredOptions[highlightedIndex]);
      }
    } else if (event.key === "Escape") {
      if (open) {
        event.preventDefault();
        closeList();
      }
    } else if (event.key === "Tab") {
      closeList();
    }
  }

  const activeOptionId =
    open && highlightedIndex >= 0 && filteredOptions[highlightedIndex]
      ? `${optionIdPrefix}-${highlightedIndex}`
      : undefined;
  const selectedValue = value.trim().toUpperCase();

  return (
    <div
      className="relative"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          closeList();
        }
      }}
    >
      <input
        aria-activedescendant={activeOptionId}
        aria-autocomplete="list"
        aria-controls={
          open && filteredOptions.length > 0 ? listboxId : undefined
        }
        aria-describedby={describedBy}
        aria-expanded={open}
        autoCapitalize="characters"
        autoComplete="off"
        className="w-full rounded-[var(--radius-control)] border border-input bg-background px-3 py-2 pr-9"
        disabled={disabled}
        id={id}
        onChange={(event) => {
          onChange(event.target.value.toUpperCase());
          setOpen(true);
          setHighlightedIndex(-1);
        }}
        onClick={() => {
          if (!disabled) setOpen(true);
        }}
        onFocus={() => {
          if (!disabled) setOpen(true);
        }}
        onKeyDown={handleKeyDown}
        placeholder="Digite ou escolha na lista"
        role="combobox"
        spellCheck={false}
        value={value}
      />
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
      />
      {open ? (
        <div className="absolute inset-x-0 top-full z-30 mt-0.5 max-h-[min(30rem,65vh)] overflow-auto border border-muted-foreground/50 bg-background text-foreground [scrollbar-color:var(--border)_var(--muted)] [scrollbar-width:thin]">
          {filteredOptions.length > 0 ? (
            <ul aria-label="Schemas disponíveis" id={listboxId} role="listbox">
              {filteredOptions.map((schema, index) => {
                const selected = schema.toUpperCase() === selectedValue;
                const active = index === highlightedIndex || selected;
                return (
                  <li
                    aria-selected={selected}
                    className={`cursor-pointer px-3.5 py-1.5 text-sm ${
                      active
                        ? "bg-muted-foreground/60 text-foreground"
                        : "text-popover-foreground hover:bg-muted-foreground/60 hover:text-foreground"
                    }`}
                    id={`${optionIdPrefix}-${index}`}
                    key={schema}
                    onClick={() => selectSchema(schema)}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setHighlightedIndex(index)}
                    role="option"
                  >
                    {schema}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="px-3.5 py-1.5 text-sm text-muted-foreground">
              Nenhum schema na lista. O valor digitado será usado.
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}
