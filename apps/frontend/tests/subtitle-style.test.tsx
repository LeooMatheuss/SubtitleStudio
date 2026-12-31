import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { StylePanel } from '../src/components/editor/StylePanel';
import { overlayCss } from '../src/components/player/VideoPlayer';
import type { SubtitleStyle } from '../src/types';

const style: SubtitleStyle = {
  fontFamily: 'Inter', fontSize: 48, color: '#ffffff', bold: false, outline: true, outlineColor: '#000000',
  shadow: true, background: false, bgOpacity: 0.6, position: 'bottom',
};

describe('aparência da legenda', () => {
  it('botões mudam tamanho, cor das letras e fundo', () => {
    const onChange = vi.fn();
    render(<StylePanel style={style} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Aumentar fonte' }));
    expect(onChange).toHaveBeenLastCalledWith({ fontSize: 52 });
    fireEvent.click(screen.getByRole('button', { name: 'Diminuir fonte' }));
    expect(onChange).toHaveBeenLastCalledWith({ fontSize: 44 });
    fireEvent.click(screen.getByRole('button', { name: 'Amarelo' }));
    expect(onChange).toHaveBeenLastCalledWith({ color: '#facc15' });
    fireEvent.click(screen.getByRole('button', { name: 'Preto sólido' }));
    expect(onChange).toHaveBeenLastCalledWith({ background: true, bgOpacity: 1 });
  });

  it('a prévia acompanha o tamanho escolhido na mesma proporção do vídeo', () => {
    expect(overlayCss(style, true).fontSize).toBe('2.500cqw');
    expect(overlayCss({ ...style, fontSize: 96 }, true).fontSize).toBe('5.000cqw');
  });
});
