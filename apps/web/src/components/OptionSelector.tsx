import {
  Children,
  Fragment,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

export type OptionSelectorItem = {
  value: string;
  label: string;
  disabled?: boolean;
  group?: string;
};

type OptionSelectorProps = {
  id?: string;
  name?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  options?: OptionSelectorItem[];
  children?: ReactNode;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  title?: string;
  placeholder?: string;
  searchable?: boolean;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  /** Optional custom trigger content (e.g. compact icon trigger in Today Wake window card) */
  renderTriggerContent?: (selected: OptionSelectorItem | undefined) => ReactNode;
  /** When true, selecting an item fires onChange without retaining selection (action-menu style) */
  actionMenu?: boolean;
};

function textFromNode(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(textFromNode).join("");
  }
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return textFromNode(node.props.children);
  }
  return "";
}

function extractOptionsFromChildren(
  children: ReactNode,
  group?: string,
): OptionSelectorItem[] {
  const items: OptionSelectorItem[] = [];
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    if (child.type === Fragment) {
      const props = child.props as { children?: ReactNode };
      items.push(...extractOptionsFromChildren(props.children, group));
      return;
    }
    if (child.type === "optgroup") {
      const props = child.props as {
        label?: string;
        children?: ReactNode;
      };
      items.push(
        ...extractOptionsFromChildren(props.children, props.label ?? group),
      );
      return;
    }
    if (child.type === "option") {
      const props = child.props as {
        value?: string | number;
        disabled?: boolean;
        children?: ReactNode;
      };
      const label = textFromNode(props.children).trim();
      const value =
        props.value !== undefined ? String(props.value) : label;
      items.push({
        value,
        label: label || value,
        ...(props.disabled ? { disabled: true } : {}),
        ...(group ? { group } : {}),
      });
    }
  });
  return items;
}

function isMobileSheetMode(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia(
    "(max-width: 760px), (hover: none) and (pointer: coarse)",
  ).matches;
}

type PopoverPosition = {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
};

export function OptionSelector({
  id,
  name,
  value,
  defaultValue,
  onChange,
  options: optionsProp,
  children,
  disabled = false,
  className = "",
  title,
  placeholder,
  searchable,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  "aria-describedby": ariaDescribedBy,
  renderTriggerContent,
  actionMenu = false,
}: OptionSelectorProps) {
  const { t } = useTranslation();
  const autoId = useId();
  const listboxId = `${id ?? autoId}-listbox`;
  const titleId = `${id ?? autoId}-title`;

  const options = useMemo(
    () =>
      optionsProp !== undefined
        ? optionsProp
        : extractOptionsFromChildren(children),
    [optionsProp, children],
  );

  const isControlled = value !== undefined;
  const [uncontrolledValue, setUncontrolledValue] = useState<string>(
    () => defaultValue ?? options[0]?.value ?? "",
  );
  const currentValue = isControlled ? value : uncontrolledValue;

  const selectedOption = useMemo(
    () =>
      options.find((item) => item.value === currentValue) ??
      (!actionMenu ? options[0] : undefined),
    [options, currentValue, actionMenu],
  );

  const [open, setOpen] = useState(false);
  const [mobileMode, setMobileMode] = useState(false);
  const [popoverPos, setPopoverPos] = useState<PopoverPosition | null>(null);
  const [search, setSearch] = useState("");
  const [derivedTitle, setDerivedTitle] = useState("");
  const [focusedIndex, setFocusedIndex] = useState(-1);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const showSearch = searchable ?? options.length >= 12;

  const filteredOptions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.value.toLowerCase().includes(q) ||
        (item.group && item.group.toLowerCase().includes(q)),
    );
  }, [options, search]);

  const computePopoverPos = useCallback((): PopoverPosition | null => {
    const trigger = triggerRef.current;
    if (!trigger) return null;
    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth || 1024;
    const vh = window.innerHeight || 768;
    const margin = 12;
    const gap = 6;
    const desiredWidth = Math.min(vw - margin * 2, Math.max(rect.width, 210));
    const left = Math.max(
      margin,
      Math.min(rect.left, vw - desiredWidth - margin),
    );
    const spaceBelow = vh - rect.bottom - gap - margin;
    const spaceAbove = rect.top - gap - margin;
    const estimatedHeight = Math.min(
      340,
      options.length * 44 + (showSearch ? 56 : 16),
    );
    const openAbove =
      spaceBelow < Math.min(200, estimatedHeight) && spaceAbove > spaceBelow;
    const maxHeight = Math.max(
      140,
      Math.min(340, openAbove ? spaceAbove : spaceBelow),
    );
    const actualHeight = Math.min(estimatedHeight, maxHeight);
    const top = openAbove
      ? Math.max(margin, rect.top - gap - actualHeight)
      : Math.min(vh - margin - actualHeight, rect.bottom + gap);
    return { top, left, width: desiredWidth, maxHeight };
  }, [options.length, showSearch]);

  const close = useCallback((returnFocus = true) => {
    const dialog = dialogRef.current;
    if (dialog?.open) {
      dialog.close();
    }
    setOpen(false);
    setSearch("");
    if (returnFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  const openSelector = useCallback(() => {
    if (disabled || options.length === 0) return;
    const mobile = isMobileSheetMode();
    setMobileMode(mobile);
    if (!mobile) {
      setPopoverPos(computePopoverPos());
    } else {
      setPopoverPos(null);
    }

    if (!title && !ariaLabel && triggerRef.current) {
      const parentLabel = triggerRef.current.closest("label");
      if (parentLabel) {
        let labelText = "";
        for (const node of Array.from(parentLabel.childNodes)) {
          if (node === triggerRef.current || node.contains(triggerRef.current)) {
            break;
          }
          if (node.nodeType === Node.TEXT_NODE) {
            labelText += node.textContent ?? "";
          } else if (node instanceof HTMLElement) {
            labelText += node.textContent ?? "";
          }
        }
        setDerivedTitle(labelText.trim());
      }
    }

    const currentIdx = options.findIndex(
      (item) => item.value === currentValue && !item.disabled,
    );
    setFocusedIndex(currentIdx >= 0 ? currentIdx : 0);
    setSearch("");
    setOpen(true);
  }, [disabled, options, computePopoverPos, title, ariaLabel, currentValue]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    if (!dialog.open) {
      dialog.showModal();
    }
    const rafId = window.requestAnimationFrame(() => {
      if (showSearch && !mobileMode) {
        searchInputRef.current?.focus();
      } else {
        const activeBtn = listRef.current?.querySelector<HTMLButtonElement>(
          '[aria-selected="true"]',
        );
        if (activeBtn) {
          activeBtn.scrollIntoView({ block: "nearest" });
          activeBtn.focus();
        } else {
          listRef.current
            ?.querySelector<HTMLButtonElement>('button[role="option"]:not(:disabled)')
            ?.focus();
        }
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [open, showSearch, mobileMode]);

  useEffect(() => {
    if (!open || mobileMode) return;
    const updatePosition = () => setPopoverPos(computePopoverPos());
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, mobileMode, computePopoverPos]);

  const handleSelect = useCallback(
    (item: OptionSelectorItem) => {
      if (item.disabled) return;
      if (!isControlled && !actionMenu) {
        setUncontrolledValue(item.value);
      }
      onChange?.(item.value);
      close(true);
    },
    [isControlled, actionMenu, onChange, close],
  );

  const handleListKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const enabledIndices = filteredOptions
      .map((opt, idx) => (opt.disabled ? -1 : idx))
      .filter((idx) => idx >= 0);
    if (enabledIndices.length === 0) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      const pos = enabledIndices.indexOf(focusedIndex);
      const nextIdx =
        enabledIndices[(pos + 1) % enabledIndices.length] ?? enabledIndices[0]!;
      setFocusedIndex(nextIdx);
      listRef.current
        ?.querySelectorAll<HTMLButtonElement>('button[role="option"]')
        .item(nextIdx)
        ?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      const pos = enabledIndices.indexOf(focusedIndex);
      const prevIdx =
        enabledIndices[
          (pos - 1 + enabledIndices.length) % enabledIndices.length
        ] ?? enabledIndices[enabledIndices.length - 1]!;
      setFocusedIndex(prevIdx);
      listRef.current
        ?.querySelectorAll<HTMLButtonElement>('button[role="option"]')
        .item(prevIdx)
        ?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      const firstIdx = enabledIndices[0]!;
      setFocusedIndex(firstIdx);
      listRef.current
        ?.querySelectorAll<HTMLButtonElement>('button[role="option"]')
        .item(firstIdx)
        ?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      const lastIdx = enabledIndices[enabledIndices.length - 1]!;
      setFocusedIndex(lastIdx);
      listRef.current
        ?.querySelectorAll<HTMLButtonElement>('button[role="option"]')
        .item(lastIdx)
        ?.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    }
  };

  const sheetHeading =
    title || ariaLabel || derivedTitle || t("selectOption", "Select option");

  const visibleTriggerLabel =
    selectedOption?.label ?? placeholder ?? options[0]?.label ?? "";

  const overlay = open
    ? createPortal(
        <dialog
          ref={dialogRef}
          className={`fc-option-dialog ${mobileMode ? "is-sheet" : "is-popover"}`}
          style={
            !mobileMode && popoverPos
              ? {
                  top: `${popoverPos.top}px`,
                  left: `${popoverPos.left}px`,
                  width: `${popoverPos.width}px`,
                  maxHeight: `${popoverPos.maxHeight}px`,
                }
              : undefined
          }
          aria-labelledby={mobileMode ? titleId : undefined}
          aria-label={!mobileMode ? sheetHeading : undefined}
          onCancel={(event) => {
            event.preventDefault();
            event.stopPropagation();
            close(true);
          }}
          onClick={(event) => {
            event.stopPropagation();
            if (event.target === event.currentTarget) {
              close(true);
            }
          }}
        >
          <div
            className="fc-option-panel"
            onClick={(event) => event.stopPropagation()}
            onKeyDown={handleListKeyDown}
          >
            {mobileMode && (
              <>
                <div className="fc-option-handle" aria-hidden="true" />
                <div className="fc-option-sheet-header">
                  <h4 id={titleId}>{sheetHeading}</h4>
                  <button
                    type="button"
                    className="fc-option-close"
                    aria-label={t("close")}
                    onClick={() => close(true)}
                  >
                    ×
                  </button>
                </div>
              </>
            )}

            {showSearch && (
              <div className="fc-option-search-wrap">
                <input
                  ref={searchInputRef}
                  type="search"
                  className="fc-option-search"
                  value={search}
                  onChange={(event) => {
                    setSearch(event.currentTarget.value);
                    setFocusedIndex(0);
                  }}
                  placeholder={t("search", "Search...")}
                  aria-label={t("search", "Search")}
                />
              </div>
            )}

            <div
              ref={listRef}
              id={listboxId}
              className="fc-option-list"
              role="listbox"
              aria-label={sheetHeading}
            >
              {filteredOptions.length === 0 ? (
                <div className="fc-option-empty">
                  {t("noMatches", "No matching options")}
                </div>
              ) : (
                filteredOptions.map((item, idx) => {
                  const isSelected =
                    !actionMenu && item.value === currentValue;
                  const prevGroup =
                    idx > 0 ? filteredOptions[idx - 1]?.group : undefined;
                  const showGroupHeader =
                    Boolean(item.group) && item.group !== prevGroup;
                  return (
                    <Fragment key={`${item.group ?? ""}-${item.value}-${idx}`}>
                      {showGroupHeader && (
                        <div className="fc-option-group-label" role="presentation">
                          {item.group}
                        </div>
                      )}
                      <button
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        disabled={item.disabled}
                        className={`fc-option-item${isSelected ? " is-selected" : ""}`}
                        onClick={() => handleSelect(item)}
                      >
                        <span className="fc-option-item-label">
                          {item.label}
                        </span>
                        <span
                          className={`fc-option-indicator${isSelected ? " is-selected" : ""}`}
                          aria-hidden="true"
                        >
                          {isSelected ? "✓" : ""}
                        </span>
                      </button>
                    </Fragment>
                  );
                })
              )}
            </div>
          </div>
        </dialog>,
        document.body,
      )
    : null;

  return (
    <>
      {name && (
        <input
          type="hidden"
          name={name}
          value={currentValue}
          aria-hidden="true"
        />
      )}
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        disabled={disabled}
        className={`fc-option-trigger${open ? " is-open" : ""}${className ? ` ${className}` : ""}`}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (open) close(true);
          else openSelector();
        }}
        onKeyDown={(event) => {
          if (
            event.key === "ArrowDown" ||
            event.key === "ArrowUp" ||
            event.key === "Enter" ||
            event.key === " "
          ) {
            event.preventDefault();
            openSelector();
          }
        }}
      >
        {renderTriggerContent ? (
          renderTriggerContent(selectedOption)
        ) : (
          <>
            <span className="fc-option-trigger-label">
              {visibleTriggerLabel}
            </span>
            <svg
              className="fc-option-trigger-chevron"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.3"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
          </>
        )}
      </button>
      {overlay}
    </>
  );
}
