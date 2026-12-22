import { getPlayableTemplate, isPlayableId } from '../data/characters';
import { ITEM_IDS, ITEMS } from '../data/items';
import { el, elementDescription, elementLabel, statusLabel, statusTooltip } from './dom';
import type {
  BattleAction,
  BattleEvent,
  BattleState,
  CharacterId,
  Combatant,
  ItemId,
  MoveDef,
  UnitId,
} from '../types/game';

export type ScreenAnchorFn = (unitId: UnitId) => { x: number; y: number } | null;

export interface BattleHudCallbacks {
  onSubmitRound: (actions: readonly BattleAction[]) => void;
  onVictoryContinue: () => void;
  onRetryBattle: () => void;
  onReturnMap: () => void;
  onSelectSfx: () => void;
  onToggleSpeed: () => 1 | 2;
  initialSpeed?: 1 | 2;
  getAnchor: ScreenAnchorFn;
}

type MenuMode = 'move' | 'item' | 'swap';

type PendingSelection =
  | { readonly kind: 'move'; readonly move: MoveDef }
  | { readonly kind: 'item'; readonly itemId: ItemId };

function getPortrait(unit: Combatant): string {
  if (unit.id === 'moral_vector') {
    return '/portraits/moral_vector.svg';
  }
  if (unit.mesh.kind === 'sprite') {
    return unit.mesh.fallbackPortrait;
  }
  return '/portraits/moral_vector.svg';
}

function isCharId(id: UnitId): id is CharacterId {
  return isPlayableId(id);
}

function unitFallbackAnchor(state: BattleState, unitId: UnitId): { x: number; y: number } {
  const eIdx = state.enemies.findIndex((e) => e.id === unitId);
  if (eIdx !== -1) {
    return {
      x: Math.round(window.innerWidth * (eIdx === 0 ? 0.41 : 0.61)),
      y: Math.round(window.innerHeight * 0.28),
    };
  }
  const pIdx = state.activeParty.findIndex((p) => p.id === unitId);
  if (pIdx !== -1) {
    return {
      x: Math.round(window.innerWidth * (pIdx === 0 ? 0.34 : 0.66)),
      y: Math.round(window.innerHeight * 0.62),
    };
  }
  return {
    x: Math.round(window.innerWidth * 0.5),
    y: Math.round(window.innerHeight * 0.42),
  };
}

export class BattleHudController {
  public readonly element: HTMLElement;
  private readonly targetLayer: HTMLElement;
  private readonly popupLayer: HTMLElement;
  private readonly topLayer: HTMLElement;
  private readonly logBanner: HTMLElement;
  private readonly bottomDeck: HTMLElement;
  private readonly overlayLayer: HTMLElement;

  private state: BattleState;
  private readonly cb: BattleHudCallbacks;
  private menuMode: MenuMode = 'move';
  private queued: BattleAction[] = [];
  private activeSlot = 0;
  private pendingTarget: PendingSelection | null = null;
  private highlightedTargetId: UnitId | null = null;
  private locked = false;
  private playbackSpeed: 1 | 2 = 1;
  private popupSeq = 0;
  private readonly cardByUnitId = new Map<UnitId, HTMLButtonElement>();
  private readonly keydownHandler: (ev: KeyboardEvent) => void;

  constructor(initialState: BattleState, cb: BattleHudCallbacks) {
    this.state = initialState;
    this.cb = cb;
    this.playbackSpeed = cb.initialSpeed ?? 1;

    this.element = el('div', 'screen battle-screen');
    this.targetLayer = el('div', 'battle-target-layer');
    this.popupLayer = el('div', 'battle-popup-layer');
    this.topLayer = el('div', 'battle-top-layer');
    this.logBanner = el('div', 'battle-log-banner');
    this.bottomDeck = el('div', 'battle-bottom-deck');
    this.overlayLayer = el('div', 'battle-overlay-layer');

    this.element.append(
      this.targetLayer,
      this.popupLayer,
      this.topLayer,
      this.logBanner,
      this.bottomDeck,
      this.overlayLayer,
    );

    this.keydownHandler = (ev: KeyboardEvent): void => {
      this.handleKeydown(ev);
    };
    window.addEventListener('keydown', this.keydownHandler);

    this.render();
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.keydownHandler);
    this.cardByUnitId.clear();
  }

  public updateState(state: BattleState, locked: boolean): void {
    this.state = state;
    this.locked = locked;
    if (state.phase.kind === 'command' && !locked) {
      this.queued = [];
      this.menuMode = 'move';
      this.pendingTarget = null;
      this.highlightedTargetId = null;
      this.activeSlot = this.findNextLivingSlot(0);
    }
    this.render();
  }

  public updateDisplayState(state: BattleState): void {
    this.state = state;
    this.locked = true;
    this.renderTopAndBottom();
  }

  public setBanner(text: string): void {
    this.logBanner.textContent = text;
    this.logBanner.hidden = false;
    this.logBanner.style.fontWeight = '700';
  }

  public spawnEventPopup(ev: BattleEvent): void {
    const idx = this.popupSeq;
    this.popupSeq = (this.popupSeq + 1) % 3;
    this.renderEventPopup(ev, idx);
  }

  public spawnPopups(events: readonly BattleEvent[]): void {
    events.forEach((ev, idx) => {
      this.renderEventPopup(ev, idx);
    });
  }

  private renderEventPopup(ev: BattleEvent, idx: number): void {
    if (ev.kind === 'damage') {
      const anchor =
        this.cb.getAnchor(ev.targetId) ??
        unitFallbackAnchor(this.state, ev.targetId);
      const jitterX = ((idx % 3) - 1) * 18;
      const burst = el(
        'div',
        `starburst burst-${ev.effective}${ev.charged ? ' burst-charged' : ''}`,
      );
      burst.style.left = `${String(anchor.x + jitterX)}px`;
      burst.style.top = `${String(anchor.y - 24)}px`;
      burst.appendChild(el('span', 'burst-num', String(ev.amount)));
      if (ev.effective === 'weak') {
        burst.appendChild(el('span', 'burst-tag', 'WEAK!'));
      } else if (ev.effective === 'resist') {
        burst.appendChild(el('span', 'burst-tag', 'RESIST'));
      } else if (ev.charged) {
        burst.appendChild(el('span', 'burst-tag', '2×!'));
      }
      this.popupLayer.appendChild(burst);
      window.setTimeout(() => {
        burst.remove();
      }, 950);
    } else if (ev.kind === 'heal') {
      const anchor =
        this.cb.getAnchor(ev.targetId) ??
        unitFallbackAnchor(this.state, ev.targetId);
      const pop = el(
        'div',
        ev.resource === 'hp' ? 'float-pop pop-hp' : 'float-pop pop-mp',
        `+${String(ev.amount)} ${ev.resource.toUpperCase()}`,
      );
      pop.style.left = `${String(anchor.x)}px`;
      pop.style.top = `${String(anchor.y - 20)}px`;
      this.popupLayer.appendChild(pop);
      window.setTimeout(() => {
        pop.remove();
      }, 900);
    } else if (ev.kind === 'phase_shift') {
      const banner = el('div', 'phase-banner');
      banner.append(
        el('div', 'phase-title', ev.title),
        el('div', 'phase-line', ev.dialogue),
      );
      this.popupLayer.appendChild(banner);
      window.setTimeout(() => {
        banner.remove();
      }, 2600);
    }
  }

  private findNextLivingSlot(startIdx: number): number {
    for (let i = startIdx; i < this.state.activeParty.length; i += 1) {
      const unit = this.state.activeParty[i];
      if (unit && unit.alive) {
        return i;
      }
    }
    return this.state.activeParty.length;
  }

  private getCurrentActor(): Combatant | null {
    const unit = this.state.activeParty[this.activeSlot];
    if (unit && unit.alive) {
      return unit;
    }
    return null;
  }

  private pushAction(action: BattleAction): void {
    this.cb.onSelectSfx();
    this.pendingTarget = null;
    this.highlightedTargetId = null;
    this.queued.push(action);
    const nextSlot = this.findNextLivingSlot(this.activeSlot + 1);
    if (nextSlot >= this.state.activeParty.length) {
      this.locked = true;
      const roundActions = [...this.queued];
      this.queued = [];
      this.render();
      this.cb.onSubmitRound(roundActions);
      return;
    }
    this.activeSlot = nextSlot;
    this.menuMode = 'move';
    this.render();
  }

  private getValidTargets(): readonly Combatant[] {
    const pending = this.pendingTarget;
    if (!pending) {
      return [];
    }
    if (pending.kind === 'move') {
      if (pending.move.target === 'enemy') {
        return this.state.enemies.filter((e) => e.alive);
      }
      if (pending.move.target === 'ally') {
        return this.state.activeParty.filter((a) => a.alive);
      }
      return [];
    }
    const item = ITEMS[pending.itemId];
    if (item.target !== 'ally') {
      return [];
    }
    if (item.effect.kind === 'revive') {
      return this.state.activeParty.filter((a) => !a.alive);
    }
    return this.state.activeParty.filter((a) => a.alive);
  }

  private beginTargeting(selection: PendingSelection): void {
    this.pendingTarget = selection;
    const valid = this.getValidTargets();
    this.highlightedTargetId = valid[0]?.id ?? null;
    this.render();
  }

  private cancelTargeting(): void {
    this.pendingTarget = null;
    this.highlightedTargetId = null;
    this.render();
  }

  private setHighlight(targetId: UnitId, playSfx: boolean): void {
    if (this.highlightedTargetId === targetId) {
      return;
    }
    this.highlightedTargetId = targetId;
    if (playSfx) {
      this.cb.onSelectSfx();
    }
    for (const [id, card] of this.cardByUnitId.entries()) {
      card.classList.toggle('is-highlighted', id === targetId);
    }
    this.renderTargetLayer();
  }

  private handleKeydown(ev: KeyboardEvent): void {
    if (this.locked || this.state.phase.kind !== 'command' || !this.pendingTarget) {
      return;
    }
    const valid = this.getValidTargets();
    if (valid.length === 0) {
      return;
    }
    if (ev.key === 'Escape') {
      ev.preventDefault();
      this.cb.onSelectSfx();
      this.cancelTargeting();
      return;
    }
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      const targetId = this.highlightedTargetId ?? valid[0]?.id;
      if (targetId) {
        this.handleTargetPick(targetId);
      }
      return;
    }
    if (
      ev.key === 'ArrowLeft' ||
      ev.key === 'ArrowRight' ||
      ev.key === 'ArrowUp' ||
      ev.key === 'ArrowDown'
    ) {
      ev.preventDefault();
      const currentIdx = valid.findIndex((u) => u.id === this.highlightedTargetId);
      const safeIdx = currentIdx === -1 ? 0 : currentIdx;
      const step = ev.key === 'ArrowLeft' || ev.key === 'ArrowUp' ? -1 : 1;
      const nextIdx = (safeIdx + step + valid.length) % valid.length;
      const nextUnit = valid[nextIdx];
      if (nextUnit) {
        this.setHighlight(nextUnit.id, true);
      }
    }
  }

  private renderTargetLayer(): void {
    this.targetLayer.textContent = '';
    if (this.locked || this.state.phase.kind !== 'command' || !this.pendingTarget) {
      return;
    }
    const valid = this.getValidTargets();
    if (valid.length === 0) {
      return;
    }
    const activeId = valid.some((u) => u.id === this.highlightedTargetId)
      ? this.highlightedTargetId
      : (valid[0]?.id ?? null);
    this.highlightedTargetId = activeId;

    for (const unit of valid) {
      const anchor =
        this.cb.getAnchor(unit.id) ?? unitFallbackAnchor(this.state, unit.id);
      const isHighlighted = unit.id === activeId;
      const hitbox = el(
        'button',
        `arena-target-hitbox${isHighlighted ? ' is-highlighted' : ''}`,
      );
      hitbox.type = 'button';
      hitbox.setAttribute('aria-label', `Target ${unit.name}`);
      hitbox.style.left = `${String(anchor.x)}px`;
      hitbox.style.top = `${String(anchor.y)}px`;

      hitbox.addEventListener('mouseenter', () => {
        this.setHighlight(unit.id, false);
      });
      hitbox.addEventListener('focus', () => {
        this.setHighlight(unit.id, false);
      });
      hitbox.addEventListener('click', () => {
        this.handleTargetPick(unit.id);
      });

      this.targetLayer.appendChild(hitbox);

      if (isHighlighted) {
        const ring = el('div', 'target-ring');
        ring.style.left = `${String(anchor.x)}px`;
        ring.style.top = `${String(anchor.y + 8)}px`;
        this.targetLayer.appendChild(ring);

        const arrowWrap = el('div', 'target-arrow-wrap');
        arrowWrap.style.left = `${String(anchor.x)}px`;
        arrowWrap.style.top = `${String(Math.max(76, anchor.y - 68))}px`;
        arrowWrap.append(
          el('div', 'target-arrow-name', unit.name),
          el('div', 'target-arrow-glyph', '▼'),
        );
        this.targetLayer.appendChild(arrowWrap);
      }
    }
  }

  private handleTargetPick(targetId: UnitId): void {
    const actor = this.getCurrentActor();
    const pending = this.pendingTarget;
    if (!actor || !pending) {
      return;
    }
    if (pending.kind === 'move') {
      this.pushAction({
        kind: 'move',
        actorId: actor.id,
        moveId: pending.move.id,
        targetId,
      });
    } else {
      this.pushAction({
        kind: 'item',
        actorId: actor.id,
        itemId: pending.itemId,
        targetId,
      });
    }
  }

  private renderStatusPills(unit: Combatant): HTMLElement {
    const wrap = el('div', 'status-pills');
    for (const s of unit.statuses) {
      const stacks = s.stacks ?? 1;
      const stackText =
        (s.kind === 'atk_up' || s.kind === 'def_down') && stacks > 1
          ? `×${String(stacks)}`
          : '';
      const pill = el(
        'span',
        `status-pill st-${s.kind}`,
        `${statusLabel(s.kind)}${stackText} (${String(s.turns)}t)`,
      );
      pill.title = statusTooltip(s.kind, s.turns, stacks);
      wrap.appendChild(pill);
    }
    return wrap;
  }

  private renderTopAndBottom(): void {
    this.topLayer.textContent = '';
    this.bottomDeck.textContent = '';
    this.cardByUnitId.clear();

    const validTargets = this.getValidTargets();
    if (this.pendingTarget && validTargets.length > 0) {
      const stillValid = validTargets.some((u) => u.id === this.highlightedTargetId);
      if (!stillValid) {
        this.highlightedTargetId = validTargets[0]?.id ?? null;
      }
    } else if (!this.pendingTarget) {
      this.highlightedTargetId = null;
    }

    // Top bar: Turn + Speed toggle + Enemy status plates
    const topLeft = el('div', 'battle-top-left');
    const turnPill = el('div', 'turn-pill');
    turnPill.append(
      el('div', 'turn-num', `TURN ${String(this.state.turn)}`),
      el('div', 'turn-enc', this.state.encounter.name),
    );
    const speedBtn = el(
      'button',
      `btn btn-sm speed-toggle-btn${this.playbackSpeed === 2 ? ' is-fast' : ''}`,
      this.playbackSpeed === 2 ? '▶▶ 2×' : '▶ 1×',
    );
    speedBtn.type = 'button';
    speedBtn.title = 'Toggle battle animation speed (1× / 2×)';
    speedBtn.addEventListener('click', () => {
      this.cb.onSelectSfx();
      this.playbackSpeed = this.cb.onToggleSpeed();
      speedBtn.textContent = this.playbackSpeed === 2 ? '▶▶ 2×' : '▶ 1×';
      speedBtn.classList.toggle('is-fast', this.playbackSpeed === 2);
    });
    topLeft.append(turnPill, speedBtn);
    this.topLayer.appendChild(topLeft);

    const enemyStrip = el('div', 'enemy-strip');
    const needEnemyTarget =
      this.pendingTarget?.kind === 'move' && this.pendingTarget.move.target === 'enemy';
    for (const enemy of this.state.enemies) {
      const isTargetable = needEnemyTarget && enemy.alive;
      const isHighlighted = isTargetable && enemy.id === this.highlightedTargetId;
      const card = el(
        'button',
        `enemy-card${enemy.alive ? '' : ' is-ko'}${isTargetable ? ' targetable' : ''}${isHighlighted ? ' is-highlighted' : ''}`,
      );
      card.type = 'button';
      card.disabled = !isTargetable;
      const hpPct = Math.max(0, Math.min(100, (enemy.hp / enemy.stats.maxHp) * 100));
      const head = el('div', 'unit-head');
      const elemBadge = el('span', `elem-badge elem-${enemy.element}`, elementLabel(enemy.element));
      elemBadge.title = elementDescription(enemy.element);
      head.append(
        el('span', 'unit-name', enemy.phase === 2 ? `★ ${enemy.name}` : enemy.name),
        elemBadge,
      );
      const hpTrack = el('div', 'bar-track bar-enemy');
      const hpFill = el('div', 'bar-fill');
      hpFill.style.width = `${String(hpPct)}%`;
      hpTrack.appendChild(hpFill);
      const weakHint = el('span', 'unit-weak-hint', `WEAK: ${elementLabel(enemy.weakness)}`);
      weakHint.title = elementDescription(enemy.weakness);
      const meta = el('div', 'unit-meta');
      meta.append(
        el('span', 'unit-hp-text', `${String(enemy.hp)}/${String(enemy.stats.maxHp)}`),
        weakHint,
      );
      card.append(head, hpTrack, meta, this.renderStatusPills(enemy));
      card.addEventListener('mouseenter', () => {
        if (isTargetable) {
          this.setHighlight(enemy.id, false);
        }
      });
      card.addEventListener('click', () => {
        if (isTargetable) {
          this.handleTargetPick(enemy.id);
        }
      });
      this.cardByUnitId.set(enemy.id, card);
      enemyStrip.appendChild(card);
    }
    this.topLayer.appendChild(enemyStrip);

    // Bottom Left: Active Party cards
    const partyCol = el('div', 'party-col');
    const needAllyTarget =
      (this.pendingTarget?.kind === 'move' && this.pendingTarget.move.target === 'ally') ||
      (this.pendingTarget?.kind === 'item' &&
        ITEMS[this.pendingTarget.itemId].target === 'ally');
    const isReviveItem =
      this.pendingTarget?.kind === 'item' &&
      ITEMS[this.pendingTarget.itemId].effect.kind === 'revive';

    this.state.activeParty.forEach((ally, idx) => {
      const canTarget =
        needAllyTarget && (isReviveItem ? !ally.alive : ally.alive);
      const isHighlighted = canTarget && ally.id === this.highlightedTargetId;
      const isActing = !this.locked && this.state.phase.kind === 'command' && idx === this.activeSlot;
      const card = el(
        'button',
        `ally-card${isActing ? ' is-acting' : ''}${ally.alive ? '' : ' is-ko'}${canTarget ? ' targetable' : ''}${isHighlighted ? ' is-highlighted' : ''}`,
      );
      card.type = 'button';
      card.disabled = !canTarget;

      const img = document.createElement('img');
      img.className = 'ally-portrait';
      img.src = getPortrait(ally);
      img.alt = ally.name;

      const info = el('div', 'ally-info');
      const head = el('div', 'unit-head');
      const allyElem = el('span', `elem-badge elem-${ally.element}`, elementLabel(ally.element));
      allyElem.title = elementDescription(ally.element);
      head.append(
        el('span', 'unit-name', ally.name),
        allyElem,
        el('span', 'unit-lv', `Lv.${String(ally.level)}`),
      );
      const hpPct = Math.max(0, Math.min(100, (ally.hp / ally.stats.maxHp) * 100));
      const mpPct = Math.max(0, Math.min(100, (ally.mp / ally.stats.maxMp) * 100));

      const hpRow = el('div', 'bar-row');
      const hpTrack = el('div', 'bar-track bar-hp');
      const hpFill = el('div', 'bar-fill');
      hpFill.style.width = `${String(hpPct)}%`;
      hpTrack.appendChild(hpFill);
      hpRow.append(el('span', 'bar-lbl', 'HP'), hpTrack, el('span', 'bar-val', `${String(ally.hp)}/${String(ally.stats.maxHp)}`));

      const mpRow = el('div', 'bar-row');
      const mpTrack = el('div', 'bar-track bar-mp');
      const mpFill = el('div', 'bar-fill');
      mpFill.style.width = `${String(mpPct)}%`;
      mpTrack.appendChild(mpFill);
      mpRow.append(el('span', 'bar-lbl', 'MP'), mpTrack, el('span', 'bar-val', `${String(ally.mp)}/${String(ally.stats.maxMp)}`));

      info.append(head, hpRow, mpRow, this.renderStatusPills(ally));
      card.append(img, info);

      card.addEventListener('mouseenter', () => {
        if (canTarget) {
          this.setHighlight(ally.id, false);
        }
      });
      card.addEventListener('click', () => {
        if (canTarget) {
          this.handleTargetPick(ally.id);
        }
      });
      this.cardByUnitId.set(ally.id, card);
      partyCol.appendChild(card);
    });

    // Bottom Right: Command Panel (Pokémon double-battle 2×2 Move Grid!)
    const cmdCol = el('div', 'command-panel');
    const actor = this.getCurrentActor();
    if (this.locked || this.state.phase.kind !== 'command' || !actor) {
      cmdCol.appendChild(el('div', 'command-wait', 'Resolving round…'));
    } else {
      const cmdHead = el('div', 'command-head');
      cmdHead.appendChild(
        el('div', 'acting-label', `${actor.name}’s Command`),
      );
      const tabRow = el('div', 'cmd-tabs');
      const moveTab = el('button', this.menuMode === 'move' ? 'tab active' : 'tab', 'Move');
      const itemTab = el('button', this.menuMode === 'item' ? 'tab active' : 'tab', 'Item');
      const swapTab = el('button', this.menuMode === 'swap' ? 'tab active' : 'tab', 'Swap');
      const guardBtn = el('button', 'tab tab-guard', 'Guard');

      moveTab.addEventListener('click', () => {
        this.cb.onSelectSfx();
        this.menuMode = 'move';
        this.pendingTarget = null;
        this.render();
      });
      itemTab.addEventListener('click', () => {
        this.cb.onSelectSfx();
        this.menuMode = 'item';
        this.pendingTarget = null;
        this.render();
      });
      swapTab.addEventListener('click', () => {
        this.cb.onSelectSfx();
        this.menuMode = 'swap';
        this.pendingTarget = null;
        this.render();
      });
      guardBtn.addEventListener('click', () => {
        this.pushAction({ kind: 'guard', actorId: actor.id });
      });
      tabRow.append(moveTab, itemTab, swapTab, guardBtn);
      cmdHead.appendChild(tabRow);
      cmdCol.appendChild(cmdHead);

      if (this.pendingTarget) {
        const cancelBtn = el('button', 'btn btn-danger btn-xs cmd-back', '✕ Cancel');
        cancelBtn.type = 'button';
        cancelBtn.addEventListener('click', () => {
          this.cb.onSelectSfx();
          this.cancelTargeting();
        });
        cmdHead.appendChild(cancelBtn);
      } else if (this.queued.length > 0) {
        const backBtn = el('button', 'btn btn-ghost btn-xs cmd-back', '↺ Undo');
        backBtn.type = 'button';
        backBtn.addEventListener('click', () => {
          this.queued.pop();
          this.activeSlot = this.findNextLivingSlot(0);
          this.cancelTargeting();
        });
        cmdHead.appendChild(backBtn);
      }

      if (this.menuMode === 'move') {
        const moveGrid = el('div', 'move-grid');
        for (const move of actor.moves) {
          const canAfford = actor.mp >= move.mpCost;
          const isSelected =
            this.pendingTarget?.kind === 'move' && this.pendingTarget.move.id === move.id;
          const btn = el(
            'button',
            `move-btn elem-border-${move.element}${isSelected ? ' is-selected' : ''}`,
          );
          btn.disabled = !canAfford;
          const top = el('div', 'move-top');
          top.append(
            el('span', 'move-name', move.name),
            el('span', 'move-mp', move.mpCost === 0 ? 'FREE' : `${String(move.mpCost)} MP`),
          );
          const moveElemBadge = el('span', `elem-badge elem-${move.element}`, elementLabel(move.element));
          moveElemBadge.title = elementDescription(move.element);
          const sub = el('div', 'move-sub');
          sub.append(
            moveElemBadge,
            el('span', 'move-desc', move.description),
          );
          btn.append(top, sub);
          btn.addEventListener('click', () => {
            this.cb.onSelectSfx();
            if (move.target === 'self' || move.target === 'all_allies') {
              this.pushAction({
                kind: 'move',
                actorId: actor.id,
                moveId: move.id,
                targetId: actor.id,
              });
              return;
            }
            if (move.target === 'all_enemies') {
              const firstEnemy = this.state.enemies.find((e) => e.alive);
              this.pushAction({
                kind: 'move',
                actorId: actor.id,
                moveId: move.id,
                targetId: firstEnemy?.id ?? actor.id,
              });
              return;
            }
            const livingCount =
              move.target === 'enemy'
                ? this.state.enemies.filter((e) => e.alive).length
                : this.state.activeParty.filter((a) => a.alive).length;
            if (livingCount <= 1) {
              const autoTarget =
                move.target === 'enemy'
                  ? this.state.enemies.find((e) => e.alive)
                  : this.state.activeParty.find((a) => a.alive);
              this.pushAction({
                kind: 'move',
                actorId: actor.id,
                moveId: move.id,
                targetId: autoTarget?.id ?? actor.id,
              });
              return;
            }
            this.beginTargeting({ kind: 'move', move });
          });
          moveGrid.appendChild(btn);
        }
        cmdCol.appendChild(moveGrid);
      } else if (this.menuMode === 'item') {
        const list = el('div', 'sub-grid');
        let anyItems = false;
        for (const itemId of ITEM_IDS) {
          const qty = this.state.inventory[itemId];
          if (qty <= 0) {
            continue;
          }
          anyItems = true;
          const item = ITEMS[itemId];
          const btn = el('button', 'sub-btn');
          btn.append(
            el('div', 'sub-btn-title', `${item.name} ×${String(qty)}`),
            el('div', 'sub-btn-desc', item.description),
          );
          btn.addEventListener('click', () => {
            this.cb.onSelectSfx();
            if (item.target === 'all_allies') {
              this.pushAction({
                kind: 'item',
                actorId: actor.id,
                itemId,
                targetId: actor.id,
              });
              return;
            }
            if (item.effect.kind === 'revive') {
              const koTarget =
                this.state.activeParty.find((a) => !a.alive) ??
                this.state.bench.find((b) => !b.alive);
              if (koTarget) {
                this.pushAction({
                  kind: 'item',
                  actorId: actor.id,
                  itemId,
                  targetId: koTarget.id,
                });
                return;
              }
              this.logBanner.textContent = 'No KO’d ally to revive!';
              return;
            }
            this.beginTargeting({ kind: 'item', itemId });
          });
          list.appendChild(btn);
        }
        if (!anyItems) {
          list.appendChild(el('div', 'empty-msg', 'Inventory empty — buy items at Camp!'));
        }
        cmdCol.appendChild(list);
      } else {
        const list = el('div', 'sub-grid');
        const livingBench = this.state.bench.filter((b) => b.alive);
        for (const benchUnit of livingBench) {
          if (!isCharId(benchUnit.id)) {
            continue;
          }
          const tpl = getPlayableTemplate(benchUnit.id);
          const btn = el('button', 'sub-btn swap-btn');
          const img = document.createElement('img');
          img.src = tpl.portrait;
          img.alt = tpl.name;
          img.className = 'swap-thumb';
          const info = el('div', 'swap-info');
          info.append(
            el('div', 'sub-btn-title', `${benchUnit.name} Lv.${String(benchUnit.level)}`),
            el('div', 'sub-btn-desc', `${elementLabel(benchUnit.element)} · HP ${String(benchUnit.hp)}/${String(benchUnit.stats.maxHp)}`),
          );
          btn.append(img, info);
          btn.addEventListener('click', () => {
            if (isCharId(benchUnit.id)) {
              this.pushAction({
                kind: 'swap',
                actorId: actor.id,
                benchId: benchUnit.id,
              });
            }
          });
          list.appendChild(btn);
        }
        if (livingBench.length === 0) {
          list.appendChild(el('div', 'empty-msg', 'No living bench allies available.'));
        }
        cmdCol.appendChild(list);
      }
    }

    this.bottomDeck.append(partyCol, cmdCol);
  }

  private render(): void {
    this.overlayLayer.textContent = '';

    this.renderTopAndBottom();

    // Recent log line (never overwrite live playback banner while locked)
    if (!this.locked) {
      const latestLog = this.state.log[this.state.log.length - 1] ?? '';
      this.setBanner(
        this.pendingTarget
          ? 'Hover or ←/→ to aim · Click or Enter to confirm · Esc to cancel'
          : latestLog,
      );
    }

    this.renderTargetLayer();

    // Victory / Defeat overlay
    if (this.state.phase.kind === 'victory') {
      const card = el('div', 'result-card result-victory');
      card.append(
        el('h2', 'result-title', 'VICTORY!'),
        el('div', 'result-stats', `+${String(this.state.phase.xpGain)} XP  ·  +$${String(this.state.phase.goldGain)}`),
      );
      if (this.state.phase.leveledUp.length > 0) {
        const names = this.state.phase.leveledUp
          .map((id) => getPlayableTemplate(id).name)
          .join(', ');
        card.appendChild(el('div', 'result-lvl', `LEVEL UP: ${names}!`));
      }
      const btn = el('button', 'btn btn-gold', 'Continue');
      btn.addEventListener('click', this.cb.onVictoryContinue);
      card.appendChild(btn);
      this.overlayLayer.appendChild(card);
    } else if (this.state.phase.kind === 'defeat') {
      const card = el('div', 'result-card result-defeat');
      card.append(
        el('h2', 'result-title', 'DEFEAT'),
        el('div', 'result-stats', 'Audit verdict: party wiped. Regroup and counter-pick!'),
      );
      const btns = el('div', 'result-btns');
      const retry = el('button', 'btn btn-gold', 'Retry Battle');
      retry.addEventListener('click', this.cb.onRetryBattle);
      const mapBtn = el('button', 'btn btn-ghost', 'Return to Map');
      mapBtn.addEventListener('click', this.cb.onReturnMap);
      btns.append(retry, mapBtn);
      card.appendChild(btns);
      this.overlayLayer.appendChild(card);
    }
  }
}
