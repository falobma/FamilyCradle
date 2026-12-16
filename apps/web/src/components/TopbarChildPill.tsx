import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatChildLiveAge } from "../lib/childAge";
import { ChildAvatar } from "./ChildAvatar";
import type { AvatarChild } from "./ChildAvatar";

export type TopbarChild = AvatarChild & {
  dateOfBirth: string;
};

export function TopbarChildPill({
  childrenList,
  activeChildId,
  timezone,
  onSelectChild,
  onOpenChildSettings,
}: {
  childrenList: TopbarChild[];
  activeChildId: string | null;
  timezone?: string;
  onSelectChild: (childId: string) => void;
  onOpenChildSettings: () => void;
}) {
  const { i18n, t } = useTranslation();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  const activeChild =
    childrenList.find((c) => c.id === activeChildId) ?? childrenList[0];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (!activeChild) return null;

  const liveAge = formatChildLiveAge(
    activeChild.dateOfBirth,
    i18n.resolvedLanguage ?? "id",
    timezone,
    new Date(),
    true,
  );

  return (
    <div className="topbar-child-pill-wrap" ref={wrapRef}>
      <button
        type="button"
        className="topbar-child-pill"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => {
          if (childrenList.length <= 1) {
            onOpenChildSettings();
          } else {
            setOpen((prev) => !prev);
          }
        }}
      >
        <ChildAvatar
          child={activeChild}
          size={32}
          className="topbar-child-avatar"
        />
        <span className="topbar-child-meta">
          <strong className="topbar-child-name">{activeChild.name}</strong>
          {liveAge && <span className="topbar-child-age">{liveAge}</span>}
        </span>
        {childrenList.length > 1 && (
          <span className="topbar-child-caret" aria-hidden="true">
            ▾
          </span>
        )}
      </button>

      {open && childrenList.length > 1 && (
        <div className="topbar-child-popover" role="menu">
          {childrenList.map((item) => {
            const age = formatChildLiveAge(
              item.dateOfBirth,
              i18n.resolvedLanguage ?? "id",
              timezone,
              new Date(),
              true,
            );
            const isSelected = item.id === activeChild.id;
            return (
              <button
                key={item.id}
                type="button"
                role="menuitemradio"
                aria-checked={isSelected}
                className={`topbar-child-option ${isSelected ? "is-active" : ""}`}
                onClick={() => {
                  onSelectChild(item.id);
                  setOpen(false);
                }}
              >
                <ChildAvatar child={item} size={32} />
                <span className="topbar-child-option-text">
                  <strong>{item.name}</strong>
                  <small>{age}</small>
                </span>
                {isSelected && <span aria-hidden="true">✓</span>}
              </button>
            );
          })}
          <button
            type="button"
            role="menuitem"
            className="topbar-child-manage"
            onClick={() => {
              setOpen(false);
              onOpenChildSettings();
            }}
          >
            {t("manageChildrenLink", "Kelola profil anak")}
          </button>
        </div>
      )}
    </div>
  );
}
