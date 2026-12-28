import { isMacPlatform } from './shortcuts';
import {
  useId,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ContextMenu } from './context-menu';
import { menuAnchor, menuItems, type MenuAnchor } from './menu-anchor';
export type OfficeMenuItem = {
  assistant?: string;
  assistantLabel?: string;
  label: string;
  action?: () => void;
  href?: `https://koxora.app/${'de' | 'en'}/${'legal-notice' | 'privacy-policy'}/`;
  disabled?: boolean;
  checked?: boolean;
  shortcut?: string;
  children?: OfficeMenuItem[];
  separator?: boolean;
  preview?: (active: boolean) => void;
};
function useSubmenuGroup() {
  return useState<string | null>(null);
}
export function Submenu({
  label,
  children,
  disabled = false,
  group,
}: {
  label: string;
  children: ReactNode;
  disabled?: boolean;
  group?: ReturnType<typeof useSubmenuGroup>;
}) {
  const standalone = useSubmenuGroup();
  const [active, setActive] = group ?? standalone;
  const id = useId();
  const open = !disabled && active === id;
  const [position, setPosition] = useState<{
    left: number;
    top: number;
    maxHeight?: number;
  }>({ left: 0, top: 0 });
  const trigger = useRef<HTMLButtonElement>(null),
    panel = useRef<HTMLDivElement>(null);
  const focusOnOpen = useRef(false);
  const collapseOnTap = useRef(false);
  useLayoutEffect(() => {
    if (!open) return;
    const menu = panel.current!;
    const anchor = trigger.current!.getBoundingClientRect();
    const box = menu.getBoundingClientRect();
    const margin = 6;
    const right = anchor.right - 1;
    const left = anchor.left - box.width + 1;
    if (right + box.width <= innerWidth - margin || left >= margin) {
      setPosition({
        left: right + box.width <= innerWidth - margin ? right : left,
        top: Math.max(
          margin,
          Math.min(anchor.top, innerHeight - box.height - margin),
        ),
      });
    } else {
      const below = innerHeight - anchor.bottom - margin;
      const above = anchor.top - margin;
      const opensBelow = box.height <= below || below >= above;
      const height = Math.min(box.height, opensBelow ? below : above);
      setPosition({
        left: Math.max(
          margin,
          Math.min(anchor.left, innerWidth - box.width - margin),
        ),
        top: opensBelow ? anchor.bottom : anchor.top - height,
        maxHeight: height,
      });
    }
    // Hand off focus when the menu opens so it cannot interrupt the next key.
    if (focusOnOpen.current) {
      focusOnOpen.current = false;
      menuItems(menu)[0]?.focus();
    }
  }, [open]);
  function enter() {
    if (open) {
      menuItems(panel.current!)[0]?.focus();
      return;
    }
    focusOnOpen.current = true;
    setActive(id);
  }
  function close() {
    focusOnOpen.current = false;
    setActive((current) => (current === id ? null : current));
    setPosition({ left: 0, top: 0 });
  }
  return (
    <div
      className="office-submenu"
      // Repositioning a compact menu under a stationary mouse can fire
      // pointerenter. Only actual movement should replace a keyboard choice.
      onPointerMove={(event) => {
        if (event.pointerType !== 'mouse' || disabled || open) return;
        // Move focus out of the sibling panel before hiding it.
        if (
          active &&
          document.getElementById(active)?.contains(document.activeElement)
        )
          trigger.current?.focus({ preventScroll: true });
        setActive(id);
      }}
      onPointerLeave={() => {
        if (!panel.current?.contains(document.activeElement)) close();
      }}
    >
      <button
        type="button"
        ref={trigger}
        role="menuitem"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={id}
        onPointerDown={(event) => {
          collapseOnTap.current = open && event.pointerType !== 'mouse';
        }}
        onClick={(event) => {
          if (event.detail && collapseOnTap.current) {
            close();
            trigger.current?.focus();
          } else enter();
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowRight') {
            event.preventDefault();
            event.stopPropagation();
            enter();
          }
        }}
      >
        <span>{label}</span>
        <span aria-hidden="true">›</span>
      </button>
      <div
        id={id}
        ref={panel}
        role="menu"
        aria-label={label}
        className="context-menu office-submenu-panel"
        hidden={!open}
        style={position}
        onKeyDown={(event) => {
          if (['ArrowLeft', 'Escape'].includes(event.key)) {
            event.preventDefault();
            event.stopPropagation();
            close();
            trigger.current?.focus();
          } else if (
            ['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)
          ) {
            event.preventDefault();
            event.stopPropagation();
            const items = menuItems(event.currentTarget),
              index = items.indexOf(document.activeElement as HTMLElement);
            items[
              event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? items.length - 1
                  : (index +
                      (event.key === 'ArrowDown' ? 1 : items.length - 1)) %
                    items.length
            ]?.focus();
          }
        }}
      >
        {children}
      </div>
    </div>
  );
}
function Entry({ item, close }: { item: OfficeMenuItem; close: () => void }) {
  const preview = useRef(item.preview);
  useLayoutEffect(() => {
    preview.current = item.preview;
  }, [item.preview]);
  useEffect(() => () => preview.current?.(false), []);
  const mac = isMacPlatform(navigator.platform);
  if (item.href)
    return (
      <a
        role="menuitem"
        href={item.href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={close}
        onKeyDown={(event) => {
          if (event.key === ' ') {
            event.preventDefault();
            event.currentTarget.click();
          }
        }}
      >
        {item.label}
      </a>
    );
  return (
    <button
      type="button"
      role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
      aria-label={item.label}
      aria-keyshortcuts={item.shortcut?.replace(
        'Ctrl+',
        mac ? 'Meta+' : 'Control+',
      )}
      aria-checked={item.checked}
      disabled={item.disabled}
      onFocus={(event) => {
        if (!item.preview) return;
        const button = event.currentTarget;
        // Submenus focus synchronously, before a concurrent render reattaches the canvas ref.
        queueMicrotask(() => {
          if (document.activeElement === button) preview.current?.(true);
        });
      }}
      onBlur={() => item.preview?.(false)}
      onMouseEnter={() => item.preview?.(true)}
      onMouseLeave={() => item.preview?.(false)}
      onClick={() => {
        close();
        item.action?.();
      }}
    >
      <span>
        {item.checked && <span aria-hidden="true">{'✓ '}</span>}
        {item.label}
      </span>
      {item.shortcut && (
        <kbd>
          {mac ? item.shortcut.replace('Ctrl+', '⌘ Cmd+') : item.shortcut}
        </kbd>
      )}
    </button>
  );
}
function Entries({
  items,
  close,
}: {
  items: OfficeMenuItem[];
  close: () => void;
}) {
  const group = useSubmenuGroup();
  return items.map((item, index) =>
    item.separator ? (
      <div key={index} role="separator" />
    ) : item.children ? (
      <Submenu
        key={index}
        label={item.label}
        disabled={item.disabled}
        group={group}
      >
        <Entries items={item.children} close={close} />
      </Submenu>
    ) : (
      <Entry key={index} item={item} close={close} />
    ),
  );
}
export function OfficeMenubar({
  label,
  menus,
}: {
  label: string;
  menus: { label: string; disabled?: boolean; items: OfficeMenuItem[] }[];
}) {
  const [opened, setOpened] = useState<{
    index: number;
    anchor: MenuAnchor;
  } | null>(null);
  const root = useRef<HTMLElement>(null);
  const [focused, setFocused] = useState(0);
  const activeIndex = menus[focused]?.disabled
    ? menus.findIndex((menu) => !menu.disabled)
    : focused;
  function show(index: number) {
    const button =
      root.current?.querySelectorAll<HTMLButtonElement>('button')[index];
    if (button && !button.disabled) {
      setFocused(index);
      setOpened({ index, anchor: menuAnchor(button) });
    }
  }
  function traverse(direction: number) {
    const buttons = [
      ...root.current!.querySelectorAll<HTMLButtonElement>('button'),
    ];
    let index =
      opened?.index ??
      buttons.indexOf(document.activeElement as HTMLButtonElement);
    for (let n = 0; n < buttons.length; n++) {
      index = (index + direction + buttons.length) % buttons.length;
      if (!buttons[index].disabled) {
        buttons[index].focus();
        setFocused(index);
        if (opened) show(index);
        break;
      }
    }
  }
  // Help stays visible while the preceding commands scroll at high UI scales.
  const triggers = menus.map((menu, index) => (
    <button
      key={index}
      type="button"
      role="menuitem"
      aria-haspopup="menu"
      aria-expanded={opened?.index === index}
      disabled={menu.disabled}
      tabIndex={activeIndex === index ? 0 : -1}
      onFocus={(event) => {
        setFocused(index);
        if (event.currentTarget.matches(':focus-visible'))
          event.currentTarget.scrollIntoView({
            block: 'nearest',
            inline: 'nearest',
          });
      }}
      onPointerEnter={(event) => {
        if (opened && event.pointerType === 'mouse') show(index);
      }}
      onClick={() => (opened?.index === index ? setOpened(null) : show(index))}
    >
      {menu.label}
    </button>
  ));
  return (
    <>
      <nav
        className="office-menubar"
        role="menubar"
        aria-label={label}
        ref={root}
        onKeyDown={(event) => {
          if (['ArrowLeft', 'ArrowRight'].includes(event.key)) {
            event.preventDefault();
            traverse(event.key === 'ArrowRight' ? 1 : -1);
          }
          if (['Home', 'End'].includes(event.key)) {
            event.preventDefault();
            const buttons = [
              ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
                'button',
              ),
            ];
            const index =
              event.key === 'Home'
                ? buttons.findIndex((button) => !button.disabled)
                : buttons.findLastIndex((button) => !button.disabled);
            buttons[index]?.focus();
            setFocused(index);
            if (opened) show(index);
          }
          if (['ArrowDown', 'Enter', ' '].includes(event.key)) {
            event.preventDefault();
            show(
              [...event.currentTarget.querySelectorAll('button')].indexOf(
                document.activeElement as HTMLButtonElement,
              ),
            );
          }
          if (event.key === 'Escape') setOpened(null);
        }}
      >
        <div className="office-menu-scroll" role="presentation">
          {triggers.slice(0, -1)}
        </div>
        {triggers.at(-1)}
      </nav>
      {opened && (
        <ContextMenu
          label={menus[opened.index].label}
          anchor={opened.anchor}
          onClose={() => setOpened(null)}
          onTraverse={traverse}
          keepTrigger
        >
          <Entries
            key={opened.index}
            items={menus[opened.index].items}
            close={() => {
              opened.anchor.trigger.focus({ preventScroll: true });
              setOpened(null);
            }}
          />
        </ContextMenu>
      )}
    </>
  );
}
