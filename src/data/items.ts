import type { ItemDef, ItemId } from '../types/game';

export const ITEM_IDS: readonly ItemId[] = [
  'black_coffee',
  'monster_green',
  'ointment',
  'baja_blast',
  'written_contract',
  'defib_pack',
];

export const ITEMS: Readonly<Record<ItemId, ItemDef>> = {
  black_coffee: {
    id: 'black_coffee',
    name: 'Plain Black Tea',
    price: 25,
    description: 'Heal 65 HP. Steeped, plain, zero excuses.',
    target: 'ally',
    effect: { kind: 'heal_hp', amount: 65 },
  },
  monster_green: {
    id: 'monster_green',
    name: 'Monster Green',
    price: 35,
    description: 'Restore 35 MP. Heart-palpitation nectar.',
    target: 'ally',
    effect: { kind: 'heal_mp', amount: 35 },
  },
  ointment: {
    id: 'ointment',
    name: 'Trip Ointment',
    price: 55,
    description: 'Cleanse all debuffs & heal 95 HP.',
    target: 'ally',
    effect: { kind: 'cleanse_and_heal', amount: 95 },
  },
  baja_blast: {
    id: 'baja_blast',
    name: 'Baja Blast',
    price: 70,
    description: 'Heal 75 HP to both active allies.',
    target: 'all_allies',
    effect: { kind: 'heal_hp', amount: 75 },
  },
  written_contract: {
    id: 'written_contract',
    name: 'Written Contract',
    price: 85,
    description: 'Grant Charged (2× next damage move).',
    target: 'ally',
    effect: { kind: 'grant_charge' },
  },
  defib_pack: {
    id: 'defib_pack',
    name: 'Defib Pack',
    price: 120,
    description: 'Revive a KO’d ally at 50% max HP.',
    target: 'ally',
    effect: { kind: 'revive', ratio: 0.5 },
  },
};

export const STARTING_INVENTORY: Readonly<Record<ItemId, number>> = {
  black_coffee: 2,
  monster_green: 2,
  ointment: 1,
  baja_blast: 0,
  written_contract: 0,
  defib_pack: 0,
};
