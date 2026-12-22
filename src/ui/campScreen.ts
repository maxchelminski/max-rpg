import { getPlayableTemplate } from '../data/characters';
import { ITEM_IDS, ITEMS } from '../data/items';
import { CAMP_REST_COST, getPartyMaxStats, xpForNextLevel } from '../engine/progression';
import { el, elementDescription, elementLabel } from './dom';
import type { CharacterId, ItemId, SaveState } from '../types/game';

export interface CampCallbacks {
  onBackToMap: () => void;
  onBuyItem: (itemId: ItemId) => void;
  onRest: () => void;
  onAssignLead: (slot: 0 | 1, charId: CharacterId) => void;
}

export function renderCampScreen(
  save: SaveState,
  toast: string,
  cb: CampCallbacks,
): HTMLElement {
  const root = el('div', 'screen camp-screen');

  const header = el('header', 'camp-header');
  const left = el('div', 'camp-title-group');
  left.append(
    el('h2', 'camp-title', 'Camp · Party & Supply Stop'),
    el('div', 'camp-toast', toast || 'Swap your active 2-person lead squad, rest, or stock up.'),
  );
  const right = el('div', 'camp-header-actions');
  right.appendChild(el('div', 'gold-pill', `$${String(save.gold)}`));

  const restBtn = el('button', 'btn btn-emerald btn-sm', `Full Rest ($${String(CAMP_REST_COST)})`);
  restBtn.disabled = save.gold < CAMP_REST_COST;
  restBtn.addEventListener('click', cb.onRest);

  const backBtn = el('button', 'btn btn-gold btn-sm', '← Back to Map');
  backBtn.addEventListener('click', cb.onBackToMap);

  right.append(restBtn, backBtn);
  header.append(left, right);
  root.appendChild(header);

  const grid = el('div', 'camp-grid');

  // Left: Party Roster & Kits
  const rosterPanel = el('section', 'camp-panel');
  rosterPanel.appendChild(el('h3', 'panel-heading', 'Recruited Roster (Lead Pair = Active in Battle)'));

  const recruitedIds = save.party.filter((m) => m.recruited).map((m) => m.id);
  const orderedIds = [
    ...save.activeOrder.filter((id) => recruitedIds.includes(id)),
    ...recruitedIds.filter((id) => !save.activeOrder.includes(id)),
  ];

  const cards = el('div', 'roster-list');
  for (const id of orderedIds) {
    const member = save.party.find((m) => m.id === id);
    if (!member) {
      continue;
    }
    const tpl = getPlayableTemplate(id);
    const maxStats = getPartyMaxStats(id, member.level);
    const orderIdx = orderedIds.indexOf(id);
    const isLead = orderIdx === 0 || orderIdx === 1;

    const card = el('div', isLead ? 'roster-card is-lead' : 'roster-card');
    const top = el('div', 'roster-top');
    const img = document.createElement('img');
    img.src = tpl.portrait;
    img.alt = tpl.name;
    img.className = 'roster-portrait';

    const meta = el('div', 'roster-meta');
    const nameRow = el('div', 'roster-name-row');
    const elemBadge = el('span', `elem-badge elem-${tpl.element}`, elementLabel(tpl.element));
    elemBadge.title = elementDescription(tpl.element);
    nameRow.append(
      el('strong', 'roster-name', tpl.name),
      elemBadge,
      el('span', 'roster-lv', `Lv.${String(member.level)}`),
      el('span', isLead ? 'slot-badge slot-active' : 'slot-badge', orderIdx === 0 ? 'LEAD 1' : orderIdx === 1 ? 'LEAD 2' : 'BENCH'),
    );
    meta.append(
      nameRow,
      el('div', 'roster-stats', `HP ${String(member.hp)}/${String(maxStats.maxHp)} · MP ${String(member.mp)}/${String(maxStats.maxMp)} · XP ${String(member.xp)}/${String(xpForNextLevel(member.level))}`),
      el('div', 'roster-stats', `ATK ${String(maxStats.atk)} · DEF ${String(maxStats.def)} · SPD ${String(maxStats.spd)}`),
    );

    const slotBtns = el('div', 'slot-btns');
    if (orderIdx !== 0) {
      const b1 = el('button', 'btn btn-ghost btn-xs', 'Lead 1');
      b1.addEventListener('click', () => {
        cb.onAssignLead(0, id);
      });
      slotBtns.appendChild(b1);
    }
    if (orderIdx !== 1 && recruitedIds.length >= 2) {
      const b2 = el('button', 'btn btn-ghost btn-xs', 'Lead 2');
      b2.addEventListener('click', () => {
        cb.onAssignLead(1, id);
      });
      slotBtns.appendChild(b2);
    }

    top.append(img, meta, slotBtns);
    card.appendChild(top);

    const movesRow = el('div', 'roster-moves');
    for (const move of tpl.moves) {
      const m = el('div', 'mini-move');
      const mDot = el('span', `elem-dot elem-${move.element}`);
      mDot.title = elementDescription(move.element);
      m.append(
        mDot,
        el('span', 'mini-move-name', move.name),
        el('span', 'mini-move-mp', `${String(move.mpCost)}MP`),
      );
      movesRow.appendChild(m);
    }
    card.appendChild(movesRow);
    cards.appendChild(card);
  }
  rosterPanel.appendChild(cards);

  // Right: Shop
  const shopPanel = el('section', 'camp-panel');
  shopPanel.appendChild(el('h3', 'panel-heading', 'Supply Shop'));

  const shopList = el('div', 'shop-list');
  for (const itemId of ITEM_IDS) {
    const item = ITEMS[itemId];
    const owned = save.inventory[itemId];
    const row = el('div', 'shop-item');
    const info = el('div', 'shop-item-info');
    info.append(
      el('div', 'shop-item-name', `${item.name}  (Owned: ${String(owned)})`),
      el('div', 'shop-item-desc', item.description),
    );
    const buyBtn = el('button', 'btn btn-gold btn-sm', `Buy $${String(item.price)}`);
    buyBtn.disabled = save.gold < item.price;
    buyBtn.addEventListener('click', () => {
      cb.onBuyItem(itemId);
    });
    row.append(info, buyBtn);
    shopList.appendChild(row);
  }
  shopPanel.appendChild(shopList);

  grid.append(rosterPanel, shopPanel);
  root.appendChild(grid);

  return root;
}
