"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { nextOption } from "./selectionKeys";

export type Option = { value: string; label: string };

export default function Selection({ label, value, options, onChange }: {
  label: string; value: string; options: readonly Option[]; onChange: (value: string) => void;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const selected = Math.max(0, options.findIndex(option => option.value === value));

  useEffect(() => {
    if (!open) return;
    menu.current?.focus({ preventScroll: true });
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  useEffect(() => {
    if (open) menu.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [open, active]);

  function close(restoreFocus = true) {
    setOpen(false);
    if (restoreFocus) trigger.current?.focus({ preventScroll: true });
  }

  function choose(index: number) {
    const option = options[index];
    if (option) onChange(option.value);
    close();
  }

  function onMenuKey(event: KeyboardEvent<HTMLDivElement>) {
    const next = nextOption(event.key, active, options.length);
    if (next !== null) {
      event.preventDefault();
      setActive(next);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      choose(active);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === "Tab") {
      // Let the browser move from the trigger to the next or previous control.
      close();
    } else if (event.key.length === 1 && !event.ctrlKey && !event.altKey && !event.metaKey) {
      const key = event.key.toLocaleLowerCase();
      const index = options.findIndex((option, i) => i > active && option.label.toLocaleLowerCase().startsWith(key));
      const wrapped = index < 0 ? options.findIndex(option => option.label.toLocaleLowerCase().startsWith(key)) : index;
      if (wrapped >= 0) setActive(wrapped);
    }
  }

  if (!options.length) return null;

  return <div className="mp-selection" ref={root}>
    <span id={id + "-label"} className="mp-selection-label">{label}</span>
    <button ref={trigger} type="button" className="mp-selection-trigger"
      aria-haspopup="listbox" aria-expanded={open} aria-controls={id + "-list"}
      aria-labelledby={id + "-label " + id + "-value"}
      onClick={() => {
        if (open) close();
        else { setActive(selected); setOpen(true); }
      }}
      onKeyDown={event => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        setActive(selected);
        setOpen(true);
      }}>
      <span id={id + "-value"}>{options[selected]?.label}</span><span className="mp-selection-indicator" aria-hidden="true">⌄</span>
    </button>
    {open && <div tabIndex={-1} ref={menu} className="mp-selection-menu" id={id + "-list"}
      role="listbox" aria-labelledby={id + "-label"} aria-activedescendant={id + "-option-" + active}
      onKeyDown={onMenuKey}>
      {options.map((option, index) => <div key={option.value} id={id + "-option-" + index}
        role="option" aria-selected={option.value === value} data-active={index === active}
        onMouseDown={event => event.preventDefault()} onClick={() => choose(index)}>
        <span>{option.label}</span>{option.value === value && <span className="mp-selection-indicator" aria-hidden="true">✓</span>}
      </div>)}
    </div>}
  </div>;
}
