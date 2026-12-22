import { PLAYABLE_IDS, getPlayableTemplate } from '../data/characters';
import { ITEM_IDS, ITEMS, STARTING_INVENTORY } from '../data/items';
import type {
  CharacterId,
  Combatant,
  CombatantStats,
  ItemId,
  PartyMemberState,
  SaveState,
} from '../types/game';

const SAVE_STORAGE_KEY = 'max_rpg_save_v1';
export const CAMP_REST_COST = 40;

export function xpForNextLevel(level: number): number {
  return Math.max(45, Math.floor(level) * 45);
}

export function scaleStats(
  base: CombatantStats,
  growth: CombatantStats,
  level: number,
): CombatantStats {
  const delta = Math.max(0, level - 1);
  return {
    maxHp: base.maxHp + growth.maxHp * delta,
    maxMp: base.maxMp + growth.maxMp * delta,
    atk: base.atk + growth.atk * delta,
    def: base.def + growth.def * delta,
    spd: base.spd + growth.spd * delta,
  };
}

export function getPartyMaxStats(id: CharacterId, level: number): CombatantStats {
  const tpl = getPlayableTemplate(id);
  return scaleStats(tpl.baseStats, tpl.growth, level);
}

export function createNewSave(): SaveState {
  const party: PartyMemberState[] = PLAYABLE_IDS.map((id) => {
    const tpl = getPlayableTemplate(id);
    const starter = id === 'zach';
    return {
      id,
      level: 1,
      xp: 0,
      hp: tpl.baseStats.maxHp,
      mp: tpl.baseStats.maxMp,
      recruited: starter,
    };
  });

  return {
    version: 1,
    party,
    activeOrder: ['zach'],
    gold: 60,
    inventory: { ...STARTING_INVENTORY },
    clearedNodeIds: [],
    muted: false,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCharacterId(value: unknown): value is CharacterId {
  return (
    value === 'zach' ||
    value === 'ben' ||
    value === 'tom' ||
    value === 'josh' ||
    value === 'izzy' ||
    value === 'noah' ||
    value === 'alex' ||
    value === 'kent' ||
    value === 'siegel' ||
    value === 'ethan_major' ||
    value === 'ethan_maione' ||
    value === 'steven' ||
    value === 'ayako' ||
    value === 'max'
  );
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isPartyMemberState(value: unknown): value is PartyMemberState {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isCharacterId(value.id) &&
    isFiniteNumber(value.level) &&
    value.level >= 1 &&
    isFiniteNumber(value.xp) &&
    value.xp >= 0 &&
    isFiniteNumber(value.hp) &&
    value.hp >= 0 &&
    isFiniteNumber(value.mp) &&
    value.mp >= 0 &&
    typeof value.recruited === 'boolean'
  );
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

function isSaveState(value: unknown): value is SaveState {
  if (!isRecord(value)) {
    return false;
  }
  if (value.version !== 1) {
    return false;
  }
  if (!Array.isArray(value.party) || !value.party.every(isPartyMemberState)) {
    return false;
  }
  if (
    !Array.isArray(value.activeOrder) ||
    !value.activeOrder.every(isCharacterId)
  ) {
    return false;
  }
  if (!isFiniteNumber(value.gold) || value.gold < 0) {
    return false;
  }
  if (!isRecord(value.inventory)) {
    return false;
  }
  for (const itemId of ITEM_IDS) {
    const qty = value.inventory[itemId];
    if (!isFiniteNumber(qty) || qty < 0) {
      return false;
    }
  }
  if (!isStringArray(value.clearedNodeIds)) {
    return false;
  }
  return typeof value.muted === 'boolean';
}

export function loadSave(): SaveState {
  try {
    const raw = window.localStorage.getItem(SAVE_STORAGE_KEY);
    if (!raw) {
      return createNewSave();
    }
    const parsed: unknown = JSON.parse(raw);
    if (isSaveState(parsed)) {
      return parsed;
    }
    return createNewSave();
  } catch {
    return createNewSave();
  }
}

export function saveGame(save: SaveState): void {
  try {
    window.localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(save));
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

export function resetSave(): SaveState {
  const fresh = createNewSave();
  saveGame(fresh);
  return fresh;
}

export function recruitCharacters(
  save: SaveState,
  ids: readonly CharacterId[],
): SaveState {
  if (ids.length === 0) {
    return save;
  }
  const newActive = [...save.activeOrder];
  const party = save.party.map((member) => {
    if (!ids.includes(member.id) || member.recruited) {
      return member;
    }
    if (!newActive.includes(member.id)) {
      newActive.push(member.id);
    }
    const maxStats = getPartyMaxStats(member.id, member.level);
    return {
      ...member,
      recruited: true,
      hp: maxStats.maxHp,
      mp: maxStats.maxMp,
    };
  });

  // Ensure every recruited member appears in activeOrder
  for (const member of party) {
    if (member.recruited && !newActive.includes(member.id)) {
      newActive.push(member.id);
    }
  }

  return {
    ...save,
    party,
    activeOrder: newActive,
  };
}

export function grantBattleRewards(
  save: SaveState,
  activeIds: readonly CharacterId[],
  xpGain: number,
  goldGain: number,
): { readonly save: SaveState; readonly leveledUp: readonly CharacterId[] } {
  const leveledUp: CharacterId[] = [];
  const party = save.party.map((member) => {
    if (!member.recruited) {
      return member;
    }
    const share = activeIds.includes(member.id) ? 1 : 0.8;
    let xp = member.xp + Math.round(xpGain * share);
    let level = member.level;
    let hp = member.hp;
    let mp = member.mp;
    let gainedLevel = false;

    while (level < 30 && xp >= xpForNextLevel(level)) {
      xp -= xpForNextLevel(level);
      level += 1;
      gainedLevel = true;
    }

    const maxStats = getPartyMaxStats(member.id, level);
    if (gainedLevel) {
      leveledUp.push(member.id);
      hp = maxStats.maxHp;
      mp = maxStats.maxMp;
    } else {
      hp = Math.min(maxStats.maxHp, Math.max(1, hp));
      mp = Math.min(maxStats.maxMp, mp);
    }

    return { ...member, level, xp, hp, mp };
  });

  return {
    save: {
      ...save,
      party,
      gold: save.gold + goldGain,
    },
    leveledUp,
  };
}

export function syncPartyHpMp(
  save: SaveState,
  combatants: readonly Combatant[],
): SaveState {
  const byId = new Map<string, Combatant>();
  for (const c of combatants) {
    if (c.team === 'party') {
      byId.set(c.id, c);
    }
  }
  const party = save.party.map((member) => {
    const unit = byId.get(member.id);
    if (!unit) {
      return member;
    }
    const hp = unit.alive ? Math.max(1, Math.min(unit.stats.maxHp, unit.hp)) : 1;
    const mp = Math.max(0, Math.min(unit.stats.maxMp, unit.mp));
    return { ...member, hp, mp };
  });
  return { ...save, party };
}

export function buyItem(
  save: SaveState,
  itemId: ItemId,
): { readonly ok: boolean; readonly save: SaveState; readonly message: string } {
  const item = ITEMS[itemId];
  if (save.gold < item.price) {
    return { ok: false, save, message: `Need $${String(item.price)} for ${item.name}.` };
  }
  const nextQty = save.inventory[itemId] + 1;
  return {
    ok: true,
    save: {
      ...save,
      gold: save.gold - item.price,
      inventory: {
        ...save.inventory,
        [itemId]: nextQty,
      },
    },
    message: `Bought ${item.name}! (x${String(nextQty)})`,
  };
}

export function campRest(
  save: SaveState,
  free: boolean,
): { readonly ok: boolean; readonly save: SaveState; readonly message: string } {
  const cost = free ? 0 : CAMP_REST_COST;
  if (save.gold < cost) {
    return { ok: false, save, message: `Need $${String(cost)} to rest at camp.` };
  }
  const party = save.party.map((member) => {
    const maxStats = getPartyMaxStats(member.id, member.level);
    return { ...member, hp: maxStats.maxHp, mp: maxStats.maxMp };
  });
  return {
    ok: true,
    save: {
      ...save,
      gold: save.gold - cost,
      party,
    },
    message: free
      ? 'Full party healed & MP restored!'
      : `Rested at camp (-$${String(cost)}). Full HP & MP!`,
  };
}

export function markNodeCleared(save: SaveState, nodeId: string): SaveState {
  if (save.clearedNodeIds.includes(nodeId)) {
    return save;
  }
  return {
    ...save,
    clearedNodeIds: [...save.clearedNodeIds, nodeId],
  };
}

export function setLeadSlot(
  save: SaveState,
  slotIndex: 0 | 1,
  charId: CharacterId,
): SaveState {
  const recruitedIds = save.party.filter((m) => m.recruited).map((m) => m.id);
  if (!recruitedIds.includes(charId)) {
    return save;
  }
  const ordered = [
    ...save.activeOrder.filter((id) => recruitedIds.includes(id)),
    ...recruitedIds.filter((id) => !save.activeOrder.includes(id)),
  ];
  const currentIdx = ordered.indexOf(charId);
  if (currentIdx === -1 || currentIdx >= ordered.length || slotIndex >= ordered.length) {
    return save;
  }
  const existingAtSlot = ordered[slotIndex];
  if (!existingAtSlot) {
    return save;
  }
  ordered[slotIndex] = charId;
  ordered[currentIdx] = existingAtSlot;
  return {
    ...save,
    activeOrder: ordered,
  };
}

export function toggleMuted(save: SaveState): SaveState {
  return { ...save, muted: !save.muted };
}
