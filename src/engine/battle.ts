import { getPlayableTemplate } from '../data/characters';
import { getEnemyTemplate } from '../data/enemies';
import { ITEMS } from '../data/items';
import { scaleStats, xpForNextLevel } from './progression';
import {
  assertNever,
  type ActiveStatus,
  type BattleAction,
  type BattleEvent,
  type BattleState,
  type CharacterId,
  type Combatant,
  type ElementType,
  type EncounterDef,
  type ItemId,
  type MoveDef,
  type SaveState,
  type StatusKind,
  type UnitId,
} from '../types/game';

export interface ElementMatchup {
  readonly multiplier: number;
  readonly effective: 'weak' | 'normal' | 'resist';
}

// Cycle: reality > brainrot > audit > entropy > reality; support neutral
export function getElementMultiplier(
  attack: ElementType,
  defend: ElementType,
): ElementMatchup {
  if (attack === 'support' || defend === 'support') {
    return { multiplier: 1, effective: 'normal' };
  }
  const beats: Readonly<Record<Exclude<ElementType, 'support'>, Exclude<ElementType, 'support'>>> = {
    reality: 'brainrot',
    brainrot: 'audit',
    audit: 'entropy',
    entropy: 'reality',
  };
  if (beats[attack] === defend) {
    return { multiplier: 1.5, effective: 'weak' };
  }
  if (beats[defend] === attack) {
    return { multiplier: 0.75, effective: 'resist' };
  }
  return { multiplier: 1, effective: 'normal' };
}

function buildPartyCombatant(save: SaveState, id: CharacterId): Combatant | null {
  const member = save.party.find((m) => m.id === id && m.recruited);
  if (!member) {
    return null;
  }
  const tpl = getPlayableTemplate(id);
  const stats = scaleStats(tpl.baseStats, tpl.growth, member.level);
  const hp = member.hp > 0 ? Math.min(stats.maxHp, member.hp) : stats.maxHp;
  const mp = Math.min(stats.maxMp, member.mp);
  return {
    id,
    name: tpl.name,
    title: tpl.title,
    team: 'party',
    element: tpl.element,
    weakness: tpl.weakness,
    mesh: { kind: 'sprite', spriteId: id, fallbackPortrait: tpl.portrait },
    stats,
    hp,
    mp,
    level: member.level,
    moves: tpl.moves,
    statuses: [],
    alive: hp > 0,
    isBoss: false,
    phase: 1,
  };
}

function buildEnemyCombatant(
  enemyId: EncounterDef['enemies'][number],
  level: number,
): Combatant {
  const tpl = getEnemyTemplate(enemyId);
  const stats = scaleStats(tpl.baseStats, tpl.growth, level);
  return {
    id: tpl.id,
    name: tpl.name,
    title: tpl.title,
    team: 'enemy',
    element: tpl.element,
    weakness: tpl.weakness,
    mesh: tpl.mesh,
    stats,
    hp: stats.maxHp,
    mp: stats.maxMp,
    level,
    moves: tpl.moves,
    statuses: [],
    alive: true,
    isBoss: tpl.isBoss,
    phase: 1,
  };
}

export function createBattleState(
  encounter: EncounterDef,
  save: SaveState,
): BattleState {
  const recruitedIds = save.party.filter((m) => m.recruited).map((m) => m.id);
  const orderedIds: CharacterId[] = [
    ...save.activeOrder.filter((id) => recruitedIds.includes(id)),
    ...recruitedIds.filter((id) => !save.activeOrder.includes(id)),
  ];

  const allParty: Combatant[] = [];
  for (const id of orderedIds) {
    const unit = buildPartyCombatant(save, id);
    if (unit) {
      allParty.push(unit);
    }
  }

  const activeParty = allParty.slice(0, 2);
  const bench = allParty.slice(2);
  const enemies = encounter.enemies.map((enemyId) =>
    buildEnemyCombatant(enemyId, encounter.enemyLevel),
  );

  return {
    encounter,
    turn: 1,
    activeParty,
    bench,
    enemies,
    inventory: { ...save.inventory },
    phase: { kind: 'command', activeActorIndex: 0, queued: [] },
    log: [`Battle start: ${encounter.name}!`],
  };
}

function hasStatus(unit: Combatant, kind: StatusKind): boolean {
  return unit.statuses.some((s) => s.kind === kind);
}

function getStacks(unit: Combatant, kind: StatusKind): number {
  const found = unit.statuses.find((s) => s.kind === kind);
  return found ? (found.stacks ?? 1) : 0;
}

function isStackableStatus(kind: StatusKind): boolean {
  return kind === 'atk_up' || kind === 'def_down';
}

function addOrRefreshStatus(
  unit: Combatant,
  kind: StatusKind,
  turns: number,
): { readonly unit: Combatant; readonly stacks: number } {
  const existing = unit.statuses.find((s) => s.kind === kind);
  const filtered = unit.statuses.filter((s) => s.kind !== kind);
  if (isStackableStatus(kind)) {
    const nextStacks = existing ? Math.min(3, (existing.stacks ?? 1) + 1) : 1;
    const nextTurns = existing ? Math.max(existing.turns, turns) : turns;
    const nextStatus: ActiveStatus =
      nextStacks > 1
        ? { kind, turns: nextTurns, stacks: nextStacks }
        : { kind, turns: nextTurns };
    return {
      unit: {
        ...unit,
        statuses: [...filtered, nextStatus],
      },
      stacks: nextStacks,
    };
  }
  const nextTurns = existing ? Math.max(existing.turns, turns) : turns;
  return {
    unit: {
      ...unit,
      statuses: [...filtered, { kind, turns: nextTurns }],
    },
    stacks: 1,
  };
}

function removeStatus(unit: Combatant, kind: StatusKind): Combatant {
  return {
    ...unit,
    statuses: unit.statuses.filter((s) => s.kind !== kind),
  };
}

const NEGATIVE_STATUSES: readonly StatusKind[] = ['poison', 'def_down', 'stun'];
const POSITIVE_STATUSES: readonly StatusKind[] = ['atk_up', 'charged', 'guard'];

function isCharacterIdUnit(unitId: UnitId): unitId is CharacterId {
  return (
    unitId === 'zach' ||
    unitId === 'ben' ||
    unitId === 'tom' ||
    unitId === 'josh' ||
    unitId === 'izzy' ||
    unitId === 'noah' ||
    unitId === 'alex' ||
    unitId === 'kent' ||
    unitId === 'siegel' ||
    unitId === 'ethan_major' ||
    unitId === 'ethan_maione' ||
    unitId === 'steven' ||
    unitId === 'ayako' ||
    unitId === 'max'
  );
}

interface WorkingState {
  activeParty: Combatant[];
  bench: Combatant[];
  enemies: Combatant[];
  inventory: Record<ItemId, number>;
  events: BattleEvent[];
  log: string[];
}

function emit(w: WorkingState, event: BattleEvent): void {
  w.events.push(event);
  if (event.kind === 'log') {
    w.log.push(event.text);
  }
}

function getUnit(w: WorkingState, id: UnitId): Combatant | undefined {
  return (
    w.activeParty.find((u) => u.id === id) ??
    w.enemies.find((u) => u.id === id) ??
    w.bench.find((u) => u.id === id)
  );
}

function setUnit(w: WorkingState, updated: Combatant): void {
  const pIdx = w.activeParty.findIndex((u) => u.id === updated.id);
  if (pIdx !== -1) {
    w.activeParty[pIdx] = updated;
    return;
  }
  const eIdx = w.enemies.findIndex((u) => u.id === updated.id);
  if (eIdx !== -1) {
    w.enemies[eIdx] = updated;
    return;
  }
  const bIdx = w.bench.findIndex((u) => u.id === updated.id);
  if (bIdx !== -1) {
    w.bench[bIdx] = updated;
  }
}

function livingAllies(w: WorkingState, team: 'party' | 'enemy'): Combatant[] {
  const list = team === 'party' ? w.activeParty : w.enemies;
  return list.filter((u) => u.alive);
}

function livingOpponents(w: WorkingState, team: 'party' | 'enemy'): Combatant[] {
  return livingAllies(w, team === 'party' ? 'enemy' : 'party');
}

function computeDamage(
  attacker: Combatant,
  defender: Combatant,
  move: MoveDef,
  power: number,
  bonusVs: ElementType | undefined,
): { readonly amount: number; readonly effective: 'weak' | 'normal' | 'resist'; readonly charged: boolean } {
  const matchup = getElementMultiplier(move.element, defender.element);
  const atkBoost = hasStatus(attacker, 'atk_up') ? 1 + 0.25 * getStacks(attacker, 'atk_up') : 1;
  const charged = hasStatus(attacker, 'charged');
  const chargeBoost = charged ? 2 : 1;
  const defMult = hasStatus(defender, 'def_down') ? 1 + 0.25 * getStacks(defender, 'def_down') : 1;
  const guardMult = hasStatus(defender, 'guard') ? 0.5 : 1;
  const bonusMult = bonusVs && defender.element === bonusVs ? 1.25 : 1;

  const base =
    ((attacker.stats.atk * 1.45 + power) * 1.05 - defender.stats.def * 0.55) *
    0.58;
  const variance = 0.94 + Math.random() * 0.12;
  const raw =
    Math.max(4, base) *
    matchup.multiplier *
    atkBoost *
    chargeBoost *
    defMult *
    guardMult *
    bonusMult *
    variance;
  return {
    amount: Math.max(1, Math.round(raw)),
    effective: matchup.effective,
    charged,
  };
}

function applyDamage(
  w: WorkingState,
  targetId: UnitId,
  amount: number,
  effective: 'weak' | 'normal' | 'resist',
  charged: boolean,
): number {
  const target = getUnit(w, targetId);
  if (!target || !target.alive) {
    return 0;
  }
  const nextHp = Math.max(0, target.hp - amount);
  const alive = nextHp > 0;
  setUnit(w, { ...target, hp: nextHp, alive });
  emit(w, { kind: 'damage', targetId, amount, effective, charged });
  if (!alive) {
    emit(w, { kind: 'ko', unitId: targetId });
    emit(w, { kind: 'log', text: `${target.name} was knocked out!` });
  }
  return amount;
}

function resolveTargets(
  w: WorkingState,
  actor: Combatant,
  move: MoveDef,
  preferredTargetId: UnitId,
): Combatant[] {
  switch (move.target) {
    case 'self':
      return [actor];
    case 'all_allies':
      return livingAllies(w, actor.team);
    case 'all_enemies':
      return livingOpponents(w, actor.team);
    case 'ally': {
      const allies = livingAllies(w, actor.team);
      const preferred = allies.find((u) => u.id === preferredTargetId);
      return preferred ? [preferred] : allies.slice(0, 1);
    }
    case 'enemy': {
      const foes = livingOpponents(w, actor.team);
      const preferred = foes.find((u) => u.id === preferredTargetId);
      return preferred ? [preferred] : foes.slice(0, 1);
    }
    default:
      return assertNever(move.target);
  }
}

function executeMove(
  w: WorkingState,
  actor: Combatant,
  move: MoveDef,
  preferredTargetId: UnitId,
): void {
  const nextMp = Math.max(0, actor.mp - move.mpCost);
  setUnit(w, { ...actor, mp: nextMp });
  emit(w, {
    kind: 'cast',
    actorId: actor.id,
    moveName: move.name,
    vfx: move.vfx,
    element: move.element,
  });
  emit(w, { kind: 'log', text: `${actor.name} used ${move.name}!` });

  const targets = resolveTargets(w, actor, move, preferredTargetId);
  const attackerNow = getUnit(w, actor.id);
  if (!attackerNow) {
    return;
  }
  let consumedCharge = false;

  for (const effect of move.effects) {
    switch (effect.kind) {
      case 'damage': {
        const hits = effect.hits ?? 1;
        for (const t of targets) {
          for (let h = 0; h < hits; h += 1) {
            const curTarget = getUnit(w, t.id);
            const curActor = getUnit(w, actor.id);
            if (!curTarget || !curTarget.alive || !curActor) {
              break;
            }
            const res = computeDamage(
              curActor,
              curTarget,
              move,
              effect.power,
              effect.bonusVs,
            );
            applyDamage(w, curTarget.id, res.amount, res.effective, res.charged);
            if (res.charged) {
              consumedCharge = true;
            }
          }
        }
        break;
      }
      case 'drain': {
        let totalDealt = 0;
        for (const t of targets) {
          const curTarget = getUnit(w, t.id);
          const curActor = getUnit(w, actor.id);
          if (!curTarget || !curTarget.alive || !curActor) {
            continue;
          }
          const res = computeDamage(curActor, curTarget, move, effect.power, undefined);
          totalDealt += applyDamage(w, curTarget.id, res.amount, res.effective, res.charged);
          if (res.charged) {
            consumedCharge = true;
          }
        }
        if (totalDealt > 0) {
          const curActor = getUnit(w, actor.id);
          if (curActor && curActor.alive) {
            const healAmt = Math.max(1, Math.round(totalDealt * effect.healRatio));
            const nextHp = Math.min(curActor.stats.maxHp, curActor.hp + healAmt);
            setUnit(w, { ...curActor, hp: nextHp });
            emit(w, { kind: 'heal', targetId: curActor.id, amount: healAmt, resource: 'hp' });
          }
        }
        break;
      }
      case 'heal': {
        for (const t of targets) {
          const cur = getUnit(w, t.id);
          if (!cur || !cur.alive) {
            continue;
          }
          let updated: Combatant = {
            ...cur,
            hp: Math.min(cur.stats.maxHp, cur.hp + effect.amount),
          };
          emit(w, { kind: 'heal', targetId: cur.id, amount: effect.amount, resource: 'hp' });
          if (effect.cleanse) {
            for (const bad of NEGATIVE_STATUSES) {
              if (hasStatus(updated, bad)) {
                updated = removeStatus(updated, bad);
                emit(w, { kind: 'status_remove', targetId: cur.id, status: bad });
              }
            }
          }
          setUnit(w, updated);
        }
        break;
      }
      case 'mp_restore': {
        const recipients =
          move.target === 'all_allies' || move.target === 'ally'
            ? targets
            : [attackerNow];
        for (const r of recipients) {
          const cur = getUnit(w, r.id);
          if (!cur || !cur.alive) {
            continue;
          }
          const next = Math.min(cur.stats.maxMp, cur.mp + effect.amount);
          setUnit(w, { ...cur, mp: next });
          emit(w, { kind: 'heal', targetId: cur.id, amount: effect.amount, resource: 'mp' });
        }
        break;
      }
      case 'status': {
        const isBuff = POSITIVE_STATUSES.includes(effect.status);
        const recipients =
          isBuff && (move.target === 'enemy' || move.target === 'all_enemies')
            ? [attackerNow]
            : targets;
        for (const r of recipients) {
          const cur = getUnit(w, r.id);
          if (!cur || !cur.alive) {
            continue;
          }
          if (Math.random() <= effect.chance) {
            const applied = addOrRefreshStatus(cur, effect.status, effect.turns);
            setUnit(w, applied.unit);
            emit(w, {
              kind: 'status_add',
              targetId: cur.id,
              status: effect.status,
              ...(applied.stacks > 1 ? { stacks: applied.stacks } : {}),
            });
          }
        }
        break;
      }
      case 'dispel': {
        for (const t of targets) {
          const cur = getUnit(w, t.id);
          if (!cur || !cur.alive) {
            continue;
          }
          let updated = cur;
          for (const buff of POSITIVE_STATUSES) {
            if (hasStatus(updated, buff)) {
              updated = removeStatus(updated, buff);
              emit(w, { kind: 'status_remove', targetId: cur.id, status: buff });
            }
          }
          if (updated.statuses.length !== cur.statuses.length) {
            emit(w, { kind: 'log', text: `${cur.name}'s buffs were dispelled!` });
          }
          setUnit(w, updated);
        }
        break;
      }
      default:
        assertNever(effect);
    }
  }

  if (consumedCharge) {
    const curActor = getUnit(w, actor.id);
    if (curActor) {
      setUnit(w, removeStatus(curActor, 'charged'));
      emit(w, { kind: 'status_remove', targetId: curActor.id, status: 'charged' });
    }
  }
}

function executeItem(
  w: WorkingState,
  actor: Combatant,
  itemId: ItemId,
  targetId: UnitId,
): void {
  const count = w.inventory[itemId];
  if (count <= 0) {
    emit(w, { kind: 'log', text: `No ${ITEMS[itemId].name} left!` });
    return;
  }
  const item = ITEMS[itemId];
  w.inventory[itemId] = count - 1;
  emit(w, { kind: 'log', text: `${actor.name} used ${item.name}!` });

  const targets: Combatant[] =
    item.target === 'all_allies'
      ? livingAllies(w, 'party')
      : (() => {
          const t = getUnit(w, targetId);
          return t && t.team === 'party' ? [t] : livingAllies(w, 'party').slice(0, 1);
        })();

  for (const t of targets) {
    const cur = getUnit(w, t.id);
    if (!cur) {
      continue;
    }
    switch (item.effect.kind) {
      case 'heal_hp': {
        if (!cur.alive) {
          break;
        }
        const nextHp = Math.min(cur.stats.maxHp, cur.hp + item.effect.amount);
        setUnit(w, { ...cur, hp: nextHp });
        emit(w, { kind: 'heal', targetId: cur.id, amount: item.effect.amount, resource: 'hp' });
        break;
      }
      case 'heal_mp': {
        if (!cur.alive) {
          break;
        }
        const nextMp = Math.min(cur.stats.maxMp, cur.mp + item.effect.amount);
        setUnit(w, { ...cur, mp: nextMp });
        emit(w, { kind: 'heal', targetId: cur.id, amount: item.effect.amount, resource: 'mp' });
        break;
      }
      case 'revive': {
        if (cur.alive) {
          break;
        }
        const revivedHp = Math.max(1, Math.round(cur.stats.maxHp * item.effect.ratio));
        setUnit(w, { ...cur, hp: revivedHp, alive: true, statuses: [] });
        emit(w, { kind: 'heal', targetId: cur.id, amount: revivedHp, resource: 'hp' });
        emit(w, { kind: 'log', text: `${cur.name} is back in the fight!` });
        break;
      }
      case 'grant_charge': {
        if (!cur.alive) {
          break;
        }
        const charged = addOrRefreshStatus(cur, 'charged', 2);
        setUnit(w, charged.unit);
        emit(w, { kind: 'status_add', targetId: cur.id, status: 'charged' });
        break;
      }
      case 'cleanse_and_heal': {
        if (!cur.alive) {
          break;
        }
        let updated: Combatant = {
          ...cur,
          hp: Math.min(cur.stats.maxHp, cur.hp + item.effect.amount),
        };
        for (const bad of NEGATIVE_STATUSES) {
          if (hasStatus(updated, bad)) {
            updated = removeStatus(updated, bad);
            emit(w, { kind: 'status_remove', targetId: cur.id, status: bad });
          }
        }
        setUnit(w, updated);
        emit(w, { kind: 'heal', targetId: cur.id, amount: item.effect.amount, resource: 'hp' });
        break;
      }
      default:
        assertNever(item.effect);
    }
  }
}

function executeSwap(
  w: WorkingState,
  outId: UnitId,
  inId: CharacterId,
): void {
  const activeIdx = w.activeParty.findIndex((u) => u.id === outId);
  const benchIdx = w.bench.findIndex((u) => u.id === inId && u.alive);
  if (activeIdx === -1 || benchIdx === -1) {
    return;
  }
  const outUnit = w.activeParty[activeIdx];
  const inUnit = w.bench[benchIdx];
  if (!outUnit || !inUnit) {
    return;
  }
  w.activeParty[activeIdx] = inUnit;
  w.bench[benchIdx] = outUnit;
  emit(w, { kind: 'swap', outId: outUnit.id, inId });
  emit(w, { kind: 'log', text: `${outUnit.name} swaps out for ${inUnit.name}!` });
}

function autoPromoteBench(w: WorkingState): void {
  for (let i = 0; i < w.activeParty.length; i += 1) {
    const slot = w.activeParty[i];
    if (!slot || slot.alive) {
      continue;
    }
    const replacementIdx = w.bench.findIndex((b) => b.alive);
    if (replacementIdx === -1) {
      continue;
    }
    const replacement = w.bench[replacementIdx];
    if (!replacement || !isCharacterIdUnit(replacement.id)) {
      continue;
    }
    w.activeParty[i] = replacement;
    w.bench[replacementIdx] = slot;
    emit(w, { kind: 'swap', outId: slot.id, inId: replacement.id });
    emit(w, { kind: 'log', text: `${replacement.name} jumps in from the bench!` });
  }
}

function checkMaxPhaseShift(w: WorkingState): void {
  const maxUnit = w.enemies.find((e) => e.id === 'max');
  if (!maxUnit || maxUnit.phase === 2 || !maxUnit.alive) {
    return;
  }
  const mvUnit = w.enemies.find((e) => e.id === 'moral_vector');
  const maxLow = maxUnit.hp <= maxUnit.stats.maxHp * 0.5;
  const mvDown = mvUnit !== undefined && !mvUnit.alive;
  if (!maxLow && !mvDown) {
    return;
  }

  const maxAtk = addOrRefreshStatus({ ...maxUnit, phase: 2 }, 'atk_up', 4);
  const maxCharged = addOrRefreshStatus(maxAtk.unit, 'charged', 2);
  setUnit(w, maxCharged.unit);

  if (mvUnit) {
    const nextHp = mvUnit.alive
      ? mvUnit.hp
      : Math.round(mvUnit.stats.maxHp * 0.6);
    setUnit(w, { ...mvUnit, phase: 2, hp: nextHp, alive: true });
    if (!mvUnit.alive) {
      emit(w, { kind: 'heal', targetId: mvUnit.id, amount: nextHp, resource: 'hp' });
    }
  }

  emit(w, {
    kind: 'status_add',
    targetId: maxUnit.id,
    status: 'atk_up',
    ...(maxAtk.stacks > 1 ? { stacks: maxAtk.stacks } : {}),
  });
  emit(w, { kind: 'status_add', targetId: maxUnit.id, status: 'charged' });
  emit(w, {
    kind: 'phase_shift',
    unitId: maxUnit.id,
    title: 'Phase 2 · Context Window Overflow',
    dialogue:
      'Cute. You cleared the warm-up prompt. Now let’s drop the guardrails — HRE PROTOCOL: ABSOLUTE REALITY!',
  });
  emit(w, {
    kind: 'log',
    text: 'Emperor Max ascends to Phase 2! Power surges across the summit!',
  });
}

function pickEnemyAction(w: WorkingState, enemy: Combatant): BattleAction {
  const foes = livingOpponents(w, 'enemy');
  const allies = livingAllies(w, 'enemy');
  const fallbackTarget = foes[0]?.id ?? enemy.id;
  const affordable = enemy.moves.filter((m) => m.mpCost <= enemy.mp);
  const basicMove = enemy.moves[0];
  if (!basicMove || affordable.length === 0) {
    return { kind: 'guard', actorId: enemy.id };
  }

  // Emperor Max Phase 2 signature sequence
  if (enemy.id === 'max' && enemy.phase === 2) {
    const verdict = affordable.find((m) => m.id === 'max_imperial_verdict');
    const psyche = affordable.find((m) => m.id === 'max_psyche_up');
    if (verdict && hasStatus(enemy, 'charged')) {
      return { kind: 'move', actorId: enemy.id, moveId: verdict.id, targetId: fallbackTarget };
    }
    if (psyche && !hasStatus(enemy, 'charged') && Math.random() < 0.5) {
      return { kind: 'move', actorId: enemy.id, moveId: psyche.id, targetId: enemy.id };
    }
  }

  // Heal injured partner if low HP
  const lowAlly = allies.find((a) => a.hp < a.stats.maxHp * 0.45);
  const healMove = affordable.find((m) =>
    m.effects.some((ef) => ef.kind === 'heal'),
  );
  if (lowAlly && healMove && Math.random() < 0.55) {
    return {
      kind: 'move',
      actorId: enemy.id,
      moveId: healMove.id,
      targetId: lowAlly.id,
    };
  }

  // Prefer exploiting elemental weakness with offensive moves
  const offensive = affordable.filter((m) =>
    m.effects.some((ef) => ef.kind === 'damage'),
  );
  const phase2Blocked = (m: MoveDef): boolean =>
    enemy.phase === 1 &&
    (m.id === 'max_imperial_verdict' || m.id === 'mv_hallucinate');

  const pool = affordable.filter((m) => !phase2Blocked(m));
  const chosenMove =
    pool[Math.floor(Math.random() * pool.length)] ?? basicMove;

  if (chosenMove.target === 'self') {
    return { kind: 'move', actorId: enemy.id, moveId: chosenMove.id, targetId: enemy.id };
  }
  if (chosenMove.target === 'ally' || chosenMove.target === 'all_allies') {
    const hurt = [...allies].sort((a, b) => a.hp - b.hp)[0] ?? enemy;
    return { kind: 'move', actorId: enemy.id, moveId: chosenMove.id, targetId: hurt.id };
  }

  const weakFoe =
    offensive.length > 0
      ? foes.find((f) => getElementMultiplier(chosenMove.element, f.element).effective === 'weak')
      : undefined;
  const target = weakFoe ?? foes[Math.floor(Math.random() * foes.length)] ?? foes[0];
  return {
    kind: 'move',
    actorId: enemy.id,
    moveId: chosenMove.id,
    targetId: target?.id ?? fallbackTarget,
  };
}

function actionPriority(action: BattleAction, actor: Combatant): number {
  if (action.kind === 'swap') {
    return 1000;
  }
  if (action.kind === 'guard') {
    return 900;
  }
  if (action.kind === 'item') {
    return 800;
  }
  return actor.stats.spd;
}

function tickEndOfRoundStatuses(w: WorkingState): void {
  const activeUnits = [...w.activeParty, ...w.enemies];
  for (const unit of activeUnits) {
    if (!unit.alive) {
      continue;
    }
    let updated = unit;
    if (hasStatus(updated, 'poison')) {
      const tickDmg = Math.max(4, Math.round(updated.stats.maxHp * 0.08));
      const nextHp = Math.max(0, updated.hp - tickDmg);
      const alive = nextHp > 0;
      updated = { ...updated, hp: nextHp, alive };
      emit(w, {
        kind: 'damage',
        targetId: updated.id,
        amount: tickDmg,
        effective: 'normal',
        charged: false,
      });
      if (!alive) {
        emit(w, { kind: 'ko', unitId: updated.id });
        emit(w, { kind: 'log', text: `${updated.name} succumbed to poison!` });
      }
    }

    const nextStatuses: ActiveStatus[] = [];
    for (const s of updated.statuses) {
      if (s.turns <= 1) {
        emit(w, { kind: 'status_remove', targetId: updated.id, status: s.kind });
      } else {
        nextStatuses.push(
          s.stacks !== undefined && s.stacks > 1
            ? { kind: s.kind, turns: s.turns - 1, stacks: s.stacks }
            : { kind: s.kind, turns: s.turns - 1 },
        );
      }
    }
    setUnit(w, { ...updated, statuses: nextStatuses });
  }
}

export function resolveRound(
  state: BattleState,
  partyActions: readonly BattleAction[],
): { readonly state: BattleState; readonly events: readonly BattleEvent[] } {
  const w: WorkingState = {
    activeParty: state.activeParty.map((u) => ({ ...u, statuses: [...u.statuses] })),
    bench: state.bench.map((u) => ({ ...u, statuses: [...u.statuses] })),
    enemies: state.enemies.map((u) => ({ ...u, statuses: [...u.statuses] })),
    inventory: { ...state.inventory },
    events: [],
    log: [...state.log],
  };

  const enemyActions = w.enemies
    .filter((e) => e.alive)
    .map((e) => pickEnemyAction(w, e));

  const combined = [...partyActions, ...enemyActions].map((action) => {
    const actor = getUnit(w, action.actorId);
    const priority = actor ? actionPriority(action, actor) : 0;
    const isParty = actor?.team === 'party' ? 1 : 0;
    return { action, priority, isParty };
  });

  combined.sort((a, b) => {
    if (b.priority !== a.priority) {
      return b.priority - a.priority;
    }
    return b.isParty - a.isParty;
  });

  for (const entry of combined) {
    if (livingOpponents(w, 'party').length === 0) {
      break;
    }
    if (livingAllies(w, 'party').length === 0 && !w.bench.some((b) => b.alive)) {
      break;
    }

    const { action } = entry;
    const actor = getUnit(w, action.actorId);
    if (!actor || !actor.alive) {
      continue;
    }

    if (hasStatus(actor, 'stun') && action.kind !== 'swap') {
      setUnit(w, removeStatus(actor, 'stun'));
      emit(w, { kind: 'status_remove', targetId: actor.id, status: 'stun' });
      emit(w, { kind: 'log', text: `${actor.name} is stunned and skips a turn!` });
      continue;
    }

    switch (action.kind) {
      case 'swap':
        executeSwap(w, action.actorId, action.benchId);
        break;
      case 'guard': {
        const guarded = addOrRefreshStatus(
          { ...actor, mp: Math.min(actor.stats.maxMp, actor.mp + 8) },
          'guard',
          1,
        );
        setUnit(w, guarded.unit);
        emit(w, { kind: 'status_add', targetId: actor.id, status: 'guard' });
        emit(w, { kind: 'heal', targetId: actor.id, amount: 8, resource: 'mp' });
        emit(w, { kind: 'log', text: `${actor.name} guarded (+8 MP)!` });
        break;
      }
      case 'item':
        executeItem(w, actor, action.itemId, action.targetId);
        break;
      case 'move': {
        const move = actor.moves.find((m) => m.id === action.moveId);
        if (!move || actor.mp < move.mpCost) {
          const fallback = actor.moves[0];
          if (fallback) {
            executeMove(w, actor, fallback, action.targetId);
          }
          break;
        }
        executeMove(w, actor, move, action.targetId);
        break;
      }
      default:
        assertNever(action);
    }

    checkMaxPhaseShift(w);
    autoPromoteBench(w);
  }

  const enemiesAlive = w.enemies.some((e) => e.alive);
  const partyAlive =
    w.activeParty.some((p) => p.alive) || w.bench.some((b) => b.alive);

  if (enemiesAlive && partyAlive) {
    tickEndOfRoundStatuses(w);
    checkMaxPhaseShift(w);
    autoPromoteBench(w);
  }

  const finalEnemiesAlive = w.enemies.some((e) => e.alive);
  const finalPartyAlive =
    w.activeParty.some((p) => p.alive) || w.bench.some((b) => b.alive);

  let nextPhase: BattleState['phase'];
  if (!finalEnemiesAlive) {
    emit(w, { kind: 'log', text: `Victory! Gained ${String(state.encounter.xpReward)} XP and $${String(state.encounter.goldReward)}!` });
    nextPhase = {
      kind: 'victory',
      xpGain: state.encounter.xpReward,
      goldGain: state.encounter.goldReward,
      leveledUp: [],
    };
  } else if (!finalPartyAlive) {
    emit(w, { kind: 'log', text: 'The party was wiped out!' });
    nextPhase = { kind: 'defeat' };
  } else {
    nextPhase = { kind: 'command', activeActorIndex: 0, queued: [] };
  }

  return {
    state: {
      encounter: state.encounter,
      turn: state.turn + 1,
      activeParty: w.activeParty,
      bench: w.bench,
      enemies: w.enemies,
      inventory: w.inventory,
      phase: nextPhase,
      log: w.log.slice(-24),
    },
    events: w.events,
  };
}

export function previewLevelUpText(xp: number, level: number): string {
  return `${String(xp)}/${String(xpForNextLevel(level))} XP`;
}
