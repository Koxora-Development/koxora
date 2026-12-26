export interface MenuAnchor {
  x: number;
  y: number;
  trigger: HTMLElement;
}

export function menuAnchor(
  trigger: HTMLElement,
  point?: { clientX: number; clientY: number },
): MenuAnchor {
  const box = trigger.getBoundingClientRect();
  return {
    trigger,
    x: point && (point.clientX || point.clientY) ? point.clientX : box.left,
    y: point && (point.clientX || point.clientY) ? point.clientY : box.bottom,
  };
}

export const menuItems = (root: HTMLElement) =>
  [
    ...root.querySelectorAll<HTMLElement>(
      '[role="menuitem"]:not(:disabled), [role="menuitemcheckbox"]:not(:disabled)',
    ),
  ].filter(
    (el) => el.closest('[role="menu"]') === root && el.getClientRects().length,
  );
