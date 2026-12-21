import { useEffect, useId } from 'react';
import { searchText } from './search-text';
import { editingShortcut, helpShortcut } from './shortcuts';

function labelList(field: HTMLSelectElement, list: HTMLElement) {
  const by = field.getAttribute('aria-labelledby');
  if (by) {
    list.setAttribute('aria-labelledby', by);
    return;
  }
  // Wrapped labels include the entire option list in their textContent.
  const label =
    field.getAttribute('aria-label') ??
    [...field.labels]
      .flatMap((node) => [...node.childNodes])
      .filter((child) => !child.contains(field))
      .map((child) => child.textContent)
      .join(' ')
      .trim();
  if (label) list.setAttribute('aria-label', label);
}

function renderOptions(field: HTMLSelectElement, list: HTMLElement) {
  const enabled: { option: HTMLOptionElement; row: HTMLElement }[] = [];
  const groups = new Map<HTMLOptGroupElement, HTMLElement>();
  for (const [index, option] of Array.from(field.options).entries()) {
    const parent = option.parentElement;
    if (option.hidden || parent?.hidden) continue;
    let container = list;
    if (parent instanceof HTMLOptGroupElement) {
      let group = groups.get(parent);
      if (!group) {
        group = document.createElement('div');
        group.setAttribute('role', 'group');
        group.setAttribute('aria-label', parent.label);
        const heading = document.createElement('div');
        heading.className = 'studio-select-heading';
        heading.setAttribute('aria-hidden', 'true');
        heading.textContent = parent.label;
        group.append(heading);
        groups.set(parent, group);
        list.append(group);
      }
      container = group;
    }
    const row = document.createElement('div');
    row.id = `${list.id}-${index}`;
    row.setAttribute('role', 'option');
    row.setAttribute('aria-selected', String(option.selected));
    if (option.matches(':disabled')) row.setAttribute('aria-disabled', 'true');
    else enabled.push({ option, row });
    if (option.lang) row.lang = option.lang;
    if (option.dir) row.dir = option.dir;
    if (option.style.fontFamily) row.style.fontFamily = option.style.fontFamily;
    row.textContent = option.label;
    container.append(row);
  }
  return enabled;
}

function positionList(field: HTMLSelectElement, list: HTMLElement) {
  const anchor = field.getBoundingClientRect();
  const viewport = window.visualViewport;
  const left = (viewport?.offsetLeft ?? 0) + 8;
  const top = (viewport?.offsetTop ?? 0) + 8;
  const width = (viewport?.width ?? innerWidth) - 16;
  const height = (viewport?.height ?? innerHeight) - 16;
  const below = top + height - anchor.bottom - 4;
  const above = anchor.top - top - 4;
  list.style.minWidth = `${Math.min(anchor.width, width)}px`;
  list.style.maxWidth = `min(36em, ${width}px)`;
  list.style.maxHeight = `min(26em, ${Math.min(height, Math.max(88, above, below))}px)`;
  const box = list.getBoundingClientRect();
  const x = list.dir === 'rtl' ? anchor.right - box.width : anchor.left;
  const y =
    below >= box.height || below >= above
      ? anchor.bottom + 4
      : anchor.top - box.height - 4;
  list.style.left = `${Math.max(left, Math.min(x, left + width - box.width))}px`;
  list.style.top = `${Math.max(top, Math.min(y, top + height - box.height))}px`;
}

function openList(field: HTMLSelectElement, id: string, closed: () => void) {
  const list = document.createElement('div');
  list.className = 'studio-select-list';
  list.id = id;
  list.tabIndex = -1;
  list.dir = getComputedStyle(field).direction;
  list.setAttribute('role', 'listbox');
  labelList(field, list);
  const choices = renderOptions(field, list);
  const selected = list.querySelector<HTMLElement>('[aria-selected="true"]');
  // Stay inside the owning dialog, tool popover or live editor for its
  // focus and outside-click handling. The top layer escapes scrolling docks.
  list.popover = 'manual';
  const host =
    typeof list.showPopover === 'function'
      ? (field.closest('label')?.parentElement ?? field.parentElement)
      : field.closest('dialog, .studio-shell');
  host!.append(list);
  list.showPopover?.();
  field.setAttribute('aria-controls', id);
  field.setAttribute('aria-expanded', 'true');
  const listeners = new AbortController();
  const { signal } = listeners;
  let active = -1;
  const position = () => {
    if (!field.getClientRects().length || field.matches(':disabled')) close();
    else {
      positionList(field, list);
      revealActive();
    }
  };
  const resize = new ResizeObserver(position);
  resize.observe(field);
  resize.observe(list);
  // A dependent field can be repopulated while its choices are open.
  const options = new MutationObserver(() => close(true));
  options.observe(field, {
    subtree: true,
    childList: true,
    characterData: true,
    attributeFilter: ['disabled', 'hidden', 'selected', 'label', 'value'],
  });
  window.addEventListener('resize', position, { signal });
  window.addEventListener(
    'scroll',
    (event) => {
      if (event.target !== list) position();
    },
    { capture: true, signal },
  );
  window.visualViewport?.addEventListener('resize', position, { signal });
  window.visualViewport?.addEventListener('scroll', position, { signal });

  function close(restore = false) {
    if (signal.aborted) return;
    listeners.abort();
    resize.disconnect();
    options.disconnect();
    closed();
    field.removeAttribute('aria-expanded');
    field.removeAttribute('aria-controls');
    list.remove();
    if (restore) field.focus({ preventScroll: true });
  }

  function commit(index: number) {
    const option = choices[index]?.option;
    if (
      !option ||
      !field.contains(option) ||
      option.matches(':disabled') ||
      field.matches(':disabled')
    )
      return;
    close();
    if (!option.selected) {
      field.selectedIndex = option.index;
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.dispatchEvent(new Event('change', { bubbles: true }));
    }
    field.focus({ preventScroll: true });
  }

  let search = '';
  let lastTyped = 0;
  function revealActive() {
    const row = choices[active]?.row ?? selected;
    if (!row) return;
    const bounds = list.getBoundingClientRect();
    const item = row.getBoundingClientRect();
    // Scroll only the popup, never the outer dialog or workbench.
    if (item.top < bounds.top || item.height > list.clientHeight)
      list.scrollTop += item.top - bounds.top - 4;
    else if (item.bottom > bounds.bottom)
      list.scrollTop += item.bottom - bounds.bottom + 4;
  }

  function highlight(index: number) {
    choices[active]?.row.removeAttribute('data-active');
    active = Math.max(0, Math.min(choices.length - 1, index));
    const row = choices[active]?.row;
    if (!row) return;
    row.dataset.active = '';
    list.setAttribute('aria-activedescendant', row.id);
    revealActive();
  }

  function navigate(event: KeyboardEvent) {
    const key = event.key;
    const last = choices.length - 1;
    if (key === 'Escape' || key === 'F4' || (event.altKey && key === 'ArrowUp'))
      close(true);
    else if (key === 'Enter' || key === ' ') {
      if (active >= 0) commit(active);
      else close(true);
    } else if (key === 'Home') highlight(0);
    else if (key === 'End') highlight(last);
    else if (key === 'ArrowDown' && !event.altKey) highlight(active + 1);
    else if (key === 'ArrowUp') highlight(active < 0 ? last : active - 1);
    else if (key === 'PageDown' || key === 'PageUp') {
      const step = Math.max(
        1,
        Math.floor(
          list.clientHeight / (choices[active]?.row.offsetHeight || 1),
        ),
      );
      highlight(active + (key === 'PageDown' ? step : -step));
    } else if (key.length === 1 && !event.altKey) {
      const locale = document.documentElement.lang;
      const letter = searchText(locale, key);
      // Repeating a letter cycles through matches, further letters refine it.
      if (event.timeStamp - lastTyped > 700 || search === letter) search = '';
      const start = search && active >= 0 ? active : active + 1;
      search += letter;
      lastTyped = event.timeStamp;
      for (let offset = 0; offset < choices.length; offset++) {
        const index = (start + offset) % choices.length;
        if (
          searchText(locale, choices[index].option.label).startsWith(search)
        ) {
          highlight(index);
          break;
        }
      }
      return;
    }
    search = '';
  }

  list.addEventListener('mousedown', (event) => {
    if (event.target !== list) event.preventDefault();
  });
  list.addEventListener('click', (event) => {
    event.stopPropagation();
    commit(choices.findIndex(({ row }) => row === event.target));
  });
  list.addEventListener('blur', () => close(), { signal });
  field.addEventListener('change', () => close(), { signal });
  positionList(field, list);
  // Mixed values and missing resources can be selected but disabled. Keep
  // them visible, and require a deliberate move before committing a change.
  if (selected?.hasAttribute('aria-disabled')) {
    list.setAttribute('aria-activedescendant', selected.id);
    revealActive();
  } else highlight(choices.findIndex(({ option }) => option.selected));
  list.focus({ preventScroll: true });
  return { field, list, close, navigate };
}

/** Enhance only single-choice Studio fields. Native selects still own labels,
 * form values, validation, controlled updates and the forced-colors picker. */
export function useStudioSelects() {
  const id = useId();
  useEffect(() => {
    const forcedColors = matchMedia('(forced-colors: active)');
    const listeners = new AbortController();
    const capture = { capture: true, signal: listeners.signal };
    let menu: ReturnType<typeof openList> | undefined;
    function fieldFor(target: EventTarget | null) {
      if (
        target instanceof HTMLSelectElement &&
        !forcedColors.matches &&
        target.matches('.studio-shell select:enabled') &&
        !target.multiple &&
        target.size <= 1
      )
        return target;
    }
    function open(field: HTMLSelectElement) {
      menu?.close();
      menu = openList(field, id, () => {
        menu = undefined;
      });
      return menu;
    }
    window.addEventListener(
      'pointerdown',
      (event) => {
        if (
          menu &&
          event.target instanceof Node &&
          menu.list.contains(event.target)
        ) {
          event.stopImmediatePropagation();
          return;
        }
        if (menu?.field !== event.target) menu?.close();
        if (event.button === 0 && fieldFor(event.target))
          event.preventDefault();
      },
      capture,
    );
    window.addEventListener(
      'mousedown',
      (event) => {
        if (event.button === 0 && fieldFor(event.target))
          event.preventDefault();
      },
      capture,
    );
    window.addEventListener(
      'click',
      (event) => {
        // WebKit can focus a select without forwarding a label click to it.
        // Consume an explicit label activation once, only for enhanced fields.
        const target = event.target;
        const field = fieldFor(
          target instanceof HTMLLabelElement && target.htmlFor
            ? target.control
            : target,
        );
        if (!field || event.button !== 0) return;
        event.preventDefault();
        if (menu?.field === field) menu.close(true);
        else open(field);
      },
      capture,
    );
    function keydown(event: KeyboardEvent) {
      const { key } = event;
      const arrow = key === 'ArrowDown' || key === 'ArrowUp';
      const focused = menu && event.target === menu.list ? menu : null;
      if (focused && helpShortcut(event)) {
        focused.close(true);
        return;
      }
      if (focused && key !== 'Tab') {
        // Keep the surrounding editor and tool popovers out of this interaction.
        // Unhandled browser shortcuts, including zoom, keep their defaults.
        event.stopImmediatePropagation();
        if (editingShortcut(event) || key === 'Delete' || key === 'Backspace')
          event.preventDefault();
      }
      if (
        event.isComposing ||
        event.ctrlKey ||
        event.metaKey ||
        (event.altKey && !arrow)
      )
        return;
      const activate = arrow || key === 'Enter' || key === ' ' || key === 'F4';
      const navigate = key.length === 1 || key === 'Home' || key === 'End';
      if (focused) {
        if (key === 'Tab') {
          // Return to the field before the browser continues its usual tab order.
          focused.close(true);
          return;
        }
        if (
          !activate &&
          !navigate &&
          !['Escape', 'PageUp', 'PageDown'].includes(key)
        )
          return;
        event.preventDefault();
        focused.navigate(event);
        return;
      }
      const field = fieldFor(event.target);
      if (!field || (!activate && !navigate)) return;
      event.preventDefault();
      const opened = open(field);
      if (!activate) opened.navigate(event);
    }
    window.addEventListener('keydown', keydown, capture);
    forcedColors.addEventListener('change', () => menu?.close(true), capture);
    return () => {
      listeners.abort();
      menu?.close();
    };
  }, [id]);
}
