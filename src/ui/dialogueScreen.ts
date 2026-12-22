import { clearChildren, el } from './dom';
import type { StoryScene } from '../types/game';

export interface DialogueHandle {
  readonly element: HTMLElement;
  dispose: () => void;
}

export function renderDialogueScreen(
  scene: StoryScene,
  onComplete: () => void,
  onSelectSfx: () => void,
): DialogueHandle {
  const root = el('div', 'screen dialogue-screen');
  const titleBadge = el('div', 'scene-badge', scene.title);
  root.appendChild(titleBadge);

  const box = el('div', 'dq-dialogue-box');
  const portraitWrap = el('div', 'dq-portrait-wrap');
  const portraitImg = document.createElement('img');
  portraitImg.className = 'dq-portrait';
  portraitWrap.appendChild(portraitImg);

  const body = el('div', 'dq-dialogue-body');
  const header = el('div', 'dq-speaker-row');
  const speakerEl = el('div', 'dq-speaker');
  const progressEl = el('div', 'dq-progress');
  header.append(speakerEl, progressEl);

  const textEl = el('div', 'dq-text');
  const footer = el('div', 'dq-footer');
  const skipBtn = el('button', 'btn btn-ghost btn-sm', 'Skip Scene');
  const hint = el('span', 'dq-next-hint', 'Click or Space ▸');
  footer.append(skipBtn, hint);

  body.append(header, textEl, footer);
  box.append(portraitWrap, body);
  root.appendChild(box);

  let lineIndex = 0;
  let charIndex = 0;
  let timer: number | null = null;
  let finishedTyping = false;

  const stopTyping = (): void => {
    if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
  };

  const showLine = (idx: number): void => {
    stopTyping();
    const line = scene.lines[idx];
    if (!line) {
      onComplete();
      return;
    }
    speakerEl.textContent = line.speaker;
    progressEl.textContent = `${String(idx + 1)} / ${String(scene.lines.length)}`;
    portraitImg.src = line.portrait;
    portraitImg.alt = line.speaker;
    portraitWrap.dataset.mood = line.mood ?? 'neutral';

    charIndex = 0;
    finishedTyping = false;
    textEl.textContent = '';

    timer = window.setInterval(() => {
      charIndex += 2;
      if (charIndex >= line.text.length) {
        textEl.textContent = line.text;
        finishedTyping = true;
        stopTyping();
      } else {
        textEl.textContent = line.text.slice(0, charIndex);
      }
    }, 18);
  };

  const advance = (): void => {
    const line = scene.lines[lineIndex];
    if (!line) {
      onComplete();
      return;
    }
    onSelectSfx();
    if (!finishedTyping) {
      stopTyping();
      textEl.textContent = line.text;
      finishedTyping = true;
      return;
    }
    lineIndex += 1;
    if (lineIndex >= scene.lines.length) {
      onComplete();
      return;
    }
    showLine(lineIndex);
  };

  box.addEventListener('click', (ev) => {
    const target = ev.target;
    if (target instanceof HTMLElement && target.closest('button')) {
      return;
    }
    advance();
  });

  skipBtn.addEventListener('click', () => {
    onSelectSfx();
    stopTyping();
    onComplete();
  });

  const onKey = (ev: KeyboardEvent): void => {
    if (ev.key === ' ' || ev.key === 'Enter') {
      ev.preventDefault();
      advance();
    } else if (ev.key === 'Escape') {
      stopTyping();
      onComplete();
    }
  };
  window.addEventListener('keydown', onKey);

  showLine(0);

  return {
    element: root,
    dispose: () => {
      stopTyping();
      window.removeEventListener('keydown', onKey);
      clearChildren(root);
    },
  };
}
