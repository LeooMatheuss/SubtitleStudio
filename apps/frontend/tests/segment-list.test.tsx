import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SegmentList } from '../src/components/editor/SegmentList';
import type { Segment } from '../src/types';

const seg = (over: Partial<Segment> = {}): Segment => ({
  id: 's1', projectId: 'p1', idx: 0, startMs: 1000, endMs: 3000,
  sourceText: 'Hello there.', translatedText: 'Olá.', confidence: 0.9, lowConfidence: false, reviewStatus: 'pending',
  ...over,
});

function setup(segments: Segment[] = [seg()]) {
  const onPatch = vi.fn();
  render(
    <SegmentList segments={segments} selectedId={null} playheadMs={0} onSelect={() => {}} onPatch={onPatch} onAction={() => {}} />,
  );
  return { onPatch, user: userEvent.setup() };
}

describe('SegmentList — texto da tradução', () => {
  it('salva ao sair do campo', async () => {
    const { onPatch, user } = setup();
    const field = screen.getByPlaceholderText('Tradução…');
    await user.click(field);
    await user.type(field, ' Tudo bem?');
    await user.tab();
    expect(onPatch).toHaveBeenCalledWith('s1', { translatedText: 'Olá. Tudo bem?', reviewStatus: 'reviewed' });
  });

  it('Esc cancela: não salva e devolve o texto original (regressão do ENG-009)', async () => {
    const { onPatch, user } = setup();
    const field = screen.getByPlaceholderText<HTMLTextAreaElement>('Tradução…');
    await user.click(field);
    await user.type(field, ' TESTE');
    await user.keyboard('{Escape}');
    expect(onPatch).not.toHaveBeenCalled();
    expect(field.value).toBe('Olá.');
    expect(document.activeElement).not.toBe(field);
  });

  it('não salva quando o texto não mudou', async () => {
    const { onPatch, user } = setup();
    await user.click(screen.getByPlaceholderText('Tradução…'));
    await user.tab();
    expect(onPatch).not.toHaveBeenCalled();
  });

  it('mostra o valor novo do servidor quando não está em edição', () => {
    const onPatch = vi.fn();
    const props = { selectedId: null, playheadMs: 0, onSelect: () => {}, onPatch, onAction: () => {} };
    const { rerender } = render(<SegmentList segments={[seg()]} {...props} />);
    rerender(<SegmentList segments={[seg({ translatedText: 'Oi.' })]} {...props} />);
    expect(screen.getByPlaceholderText<HTMLTextAreaElement>('Tradução…').value).toBe('Oi.');
  });
});

describe('SegmentList — tempos', () => {
  it('Enter salva o tempo digitado', async () => {
    const { onPatch, user } = setup();
    const end = screen.getByTitle<HTMLInputElement>('Fim');
    await user.tripleClick(end);
    await user.keyboard('0:02.500{Enter}');
    expect(onPatch).toHaveBeenCalledWith('s1', { endMs: 2500 });
  });

  it('Esc descarta o tempo digitado e volta ao valor salvo', async () => {
    const { onPatch, user } = setup();
    const end = screen.getByTitle<HTMLInputElement>('Fim');
    await user.tripleClick(end);
    await user.keyboard('0:09.000{Escape}');
    expect(end.value).toBe('00:03.000');
    await user.tab();
    expect(onPatch).not.toHaveBeenCalled();
  });

  it('formato inválido não salva', async () => {
    const { onPatch, user } = setup();
    const start = screen.getByTitle<HTMLInputElement>('Início');
    await user.tripleClick(start);
    await user.keyboard('abc{Enter}');
    expect(onPatch).not.toHaveBeenCalled();
    expect(start.value).toBe('00:01.000');
  });
});
