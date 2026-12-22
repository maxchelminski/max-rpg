import type { ElementType, StatusKind } from '../types/game';

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

export function clearChildren(parent: HTMLElement): void {
  while (parent.firstChild) {
    parent.removeChild(parent.firstChild);
  }
}

export function elementLabel(element: ElementType): string {
  switch (element) {
    case 'reality':
      return 'NORMIE';
    case 'brainrot':
      return 'BRAINROT';
    case 'audit':
      return 'JUDGMENT';
    case 'entropy':
      return 'CHAOS';
    case 'support':
      return 'SUPPORT';
  }
}

export function elementDescription(element: ElementType): string {
  switch (element) {
    case 'reality':
      return 'NORMIE — Grounded & physical. Beats BRAINROT, weak to CHAOS.';
    case 'brainrot':
      return 'BRAINROT — Memes & surrealism. Beats JUDGMENT, weak to NORMIE.';
    case 'audit':
      return 'JUDGMENT — Logic, receipts & law. Beats CHAOS, weak to BRAINROT.';
    case 'entropy':
      return 'CHAOS — Void, spite & wildcards. Beats NORMIE, weak to JUDGMENT.';
    case 'support':
      return 'SUPPORT — Healing, buffs & cleanses. Neutral vs. all elements.';
  }
}

export function statusLabel(status: StatusKind): string {
  switch (status) {
    case 'charged':
      return '2×';
    case 'stun':
      return 'STUN';
    case 'poison':
      return 'PSN';
    case 'def_down':
      return 'DEF↓';
    case 'atk_up':
      return 'ATK↑';
    case 'guard':
      return 'GRD';
  }
}

export function statusTooltip(status: StatusKind, turns: number, stacks = 1): string {
  const turnText = `${String(turns)} ${turns === 1 ? 'turn' : 'turns'}`;
  switch (status) {
    case 'atk_up':
      return `+${String(25 * stacks)}% ATK (${String(stacks)}/3 stacks, ${turnText})`;
    case 'def_down':
      return `+${String(25 * stacks)}% DMG taken (${String(stacks)}/3 stacks, ${turnText})`;
    case 'charged':
      return `Next attack deals 2× DMG (${turnText})`;
    case 'guard':
      return `-50% DMG taken (${turnText})`;
    case 'poison':
      return `Takes 8% max HP each turn (${turnText})`;
    case 'stun':
      return `Skips next turn (${turnText})`;
  }
}
