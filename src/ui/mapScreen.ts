import { getPlayableTemplate } from '../data/characters';
import { WORLD_EDGES, WORLD_NODES, getWorldNode, isNodeUnlocked } from '../data/world';
import { el } from './dom';
import type { SaveState, WorldNode } from '../types/game';

export interface MapCallbacks {
  onSelectNode: (node: WorldNode) => void;
  onOpenCamp: () => void;
  onToggleMute: () => void;
  onResetSave: () => void;
}

export function renderMapScreen(save: SaveState, cb: MapCallbacks): HTMLElement {
  const root = el('div', 'screen map-screen');

  const topBar = el('header', 'map-topbar');
  const brand = el('div', 'map-brand');
  brand.append(
    el('div', 'map-title', 'MORAL VECTOR'),
    el('div', 'map-subtitle', '5-Act Campaign · Click a glowing node to advance'),
  );

  const partyStrip = el('div', 'map-party-strip');
  const activeTwo = save.activeOrder.slice(0, 2);
  for (const id of activeTwo) {
    const member = save.party.find((m) => m.id === id && m.recruited);
    if (!member) {
      continue;
    }
    const tpl = getPlayableTemplate(id);
    const chip = el('div', 'party-chip');
    const img = document.createElement('img');
    img.src = tpl.portrait;
    img.alt = tpl.name;
    chip.append(
      img,
      el('span', 'chip-name', `${tpl.name} Lv.${String(member.level)}`),
    );
    partyStrip.appendChild(chip);
  }

  const actions = el('div', 'map-actions');
  actions.appendChild(el('div', 'gold-pill', `$${String(save.gold)}`));

  const campBtn = el('button', 'btn btn-gold btn-sm', 'Camp / Shop');
  campBtn.addEventListener('click', cb.onOpenCamp);

  const muteBtn = el('button', 'btn btn-ghost btn-sm', save.muted ? 'Unmute' : 'Mute');
  muteBtn.addEventListener('click', cb.onToggleMute);

  const resetBtn = el('button', 'btn btn-danger btn-sm', 'Reset');
  let resetArmed = false;
  let resetTimer: number | null = null;
  const disarmReset = (): void => {
    resetArmed = false;
    if (resetTimer !== null) {
      window.clearTimeout(resetTimer);
      resetTimer = null;
    }
    resetBtn.textContent = 'Reset';
    resetBtn.classList.remove('btn-confirm-armed');
  };
  resetBtn.addEventListener('click', () => {
    if (!resetArmed) {
      resetArmed = true;
      resetBtn.textContent = 'Confirm?';
      resetBtn.classList.add('btn-confirm-armed');
      resetTimer = window.setTimeout(() => {
        disarmReset();
      }, 4000);
      return;
    }
    disarmReset();
    cb.onResetSave();
  });

  actions.append(campBtn, muteBtn, resetBtn);
  topBar.append(brand, partyStrip, actions);
  root.appendChild(topBar);

  const board = el('div', 'map-board');
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('class', 'map-lines');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('preserveAspectRatio', 'none');

  for (const [fromId, toId] of WORLD_EDGES) {
    const from = getWorldNode(fromId);
    const to = getWorldNode(toId);
    if (!from || !to) {
      continue;
    }
    const line = document.createElementNS(svgNS, 'line');
    line.setAttribute('x1', String(from.x));
    line.setAttribute('y1', String(from.y));
    line.setAttribute('x2', String(to.x));
    line.setAttribute('y2', String(to.y));
    const activeEdge = save.clearedNodeIds.includes(fromId);
    line.setAttribute('class', activeEdge ? 'map-edge edge-unlocked' : 'map-edge');
    svg.appendChild(line);
  }
  board.appendChild(svg);

  for (const node of WORLD_NODES) {
    const cleared = save.clearedNodeIds.includes(node.id);
    const unlocked = isNodeUnlocked(node, save.clearedNodeIds);
    const statusClass = cleared
      ? 'node-cleared'
      : unlocked
        ? 'node-unlocked'
        : 'node-locked';
    const btn = el('button', `map-node kind-${node.kind} ${statusClass}`);
    btn.style.left = `${String(node.x)}%`;
    btn.style.top = `${String(node.y)}%`;
    btn.disabled = !unlocked;

    const iconText =
      node.kind === 'boss'
        ? '♛'
        : node.kind === 'camp'
          ? '⛺'
          : node.kind === 'grind'
            ? '⚔'
            : '✦';
    btn.appendChild(el('span', 'node-icon', iconText));
    const label = el('div', 'node-label');
    label.append(
      el('div', 'node-name', node.name),
      el('div', 'node-sub', cleared ? `✓ ${node.subtitle}` : node.subtitle),
    );
    btn.appendChild(label);

    btn.addEventListener('click', () => {
      if (unlocked) {
        cb.onSelectNode(node);
      }
    });
    board.appendChild(btn);
  }

  root.appendChild(board);

  const actStrip = el('footer', 'map-footer');
  const clearedCount = save.clearedNodeIds.filter((id) => id.endsWith('_boss')).length;
  actStrip.append(
    el('span', 'footer-stat', `Bosses Cleared: ${String(clearedCount)} / 5`),
    el('span', 'footer-stat', `Party: ${String(save.party.filter((m) => m.recruited).length)} / 8 Recruited`),
    el('span', 'footer-tip', 'NORMIE > BRAINROT > JUDGMENT > CHAOS > NORMIE'),
  );
  root.appendChild(actStrip);

  return root;
}
