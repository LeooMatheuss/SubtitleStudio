import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Timeline } from '../src/components/editor/Timeline';
import type { Segment } from '../src/types';

const seg = (id: string, startMs: number, endMs: number): Segment => ({
  id, projectId: 'p1', idx: 0, startMs, endMs, sourceText: id, translatedText: id,
  confidence: 0.9, lowConfidence: false, reviewStatus: 'pending',
});

// Zoom inicial: 60 px por segundo → 6 px = 100 ms.
const PX_PER_SEC = 60;
const px = (ms: number) => (ms / 1000) * PX_PER_SEC;

function setup(segments: Segment[]) {
  const onMove = vi.fn();
  const onResize = vi.fn();
  render(
    <Timeline
      segments={segments} durationMs={10_000} currentMs={0} selectedId={null}
      onSelect={() => {}} onSeek={() => {}} onMove={onMove} onResize={onResize}
    />,
  );
  return { onMove, onResize };
}

function drag(el: Element, dxPx: number) {
  fireEvent.pointerDown(el, { button: 0, clientX: 100, pointerId: 1 });
  fireEvent.pointerMove(el, { clientX: 100 + dxPx, pointerId: 1 });
  fireEvent.pointerUp(el, { clientX: 100 + dxPx, pointerId: 1 });
}

const block = (id: string) => screen.getByTitle(id);
const handles = (id: string) => block(id).querySelectorAll('.cursor-ew-resize');

describe('Timeline — arraste sem sobreposição (ENG-010)', () => {
  const segments = [seg('a', 0, 1000), seg('b', 1500, 2000), seg('c', 3000, 4000)];

  it('mover livremente dentro do espaço disponível', () => {
    const { onMove } = setup(segments);
    drag(block('b'), px(500));
    expect(onMove).toHaveBeenCalledWith('b', 2000, 2500);
  });

  it('mover para a direita para ao encostar no próximo', () => {
    const { onMove } = setup(segments);
    drag(block('b'), px(5000));
    expect(onMove).toHaveBeenCalledWith('b', 2500, 3000);
  });

  it('mover para a esquerda para ao encostar no anterior', () => {
    const { onMove } = setup(segments);
    drag(block('b'), -px(5000));
    expect(onMove).toHaveBeenCalledWith('b', 1000, 1500);
  });

  it('esticar o fim para no próximo; puxar o início para no anterior', () => {
    const { onResize } = setup(segments);
    drag(handles('b')[1]!, px(5000));
    expect(onResize).toHaveBeenLastCalledWith('b', 1500, 3000);
    drag(handles('b')[0]!, -px(5000));
    expect(onResize).toHaveBeenLastCalledWith('b', 1000, 2000);
  });

  it('sobreposição que já existe (ex.: após Duplicar) não trava o arraste', () => {
    const { onResize } = setup([seg('a', 0, 2000), seg('a2', 0, 2000)]);
    drag(handles('a')[1]!, -px(1000));
    expect(onResize).toHaveBeenCalledWith('a', 0, 1000);
  });
});
