import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { TranslatorNotice, TranslatorOptions } from '../src/components/TranslatorOptions';
import type { TranslationStatus } from '../src/services/api';

const status = (ollama: Partial<TranslationStatus['ollama']>, allowNonCommercialModels = true): TranslationStatus => ({
  provider: 'ollama',
  allowNonCommercialModels,
  ollama: { url: 'http://127.0.0.1:11434', model: 'qwen2.5:7b', reachable: true, models: ['qwen2.5:7b'], modelInstalled: true, ...ollama },
});

describe('TranslatorOptions', () => {
  it('esconde o NLLB quando o servidor bloqueia modelos não comerciais', () => {
    const { container, rerender } = render(<select><TranslatorOptions allowNonCommercial /></select>);
    expect([...container.querySelectorAll('option')].map((o) => o.value)).toEqual(['ollama', 'nllb']);
    expect(screen.getByText(/só uso não comercial/)).toBeTruthy();
    rerender(<select><TranslatorOptions allowNonCommercial={false} /></select>);
    expect([...container.querySelectorAll('option')].map((o) => o.value)).toEqual(['ollama']);
  });
});

describe('TranslatorNotice', () => {
  it('Ollama pronto: nenhum aviso', () => {
    const { container } = render(<TranslatorNotice status={status({})} provider="ollama" />);
    expect(container.textContent).toBe('');
  });

  it('Ollama fora do ar: avisa e sugere o NLLB só se permitido', () => {
    const { rerender } = render(<TranslatorNotice status={status({ reachable: false, modelInstalled: false })} provider="ollama" />);
    expect(screen.getByRole('status').textContent).toMatch(/não respondeu.*ollama pull qwen2\.5:7b.*NLLB-200/);
    rerender(<TranslatorNotice status={status({ reachable: false, modelInstalled: false }, false)} provider="ollama" />);
    expect(screen.getByRole('status').textContent).not.toMatch(/NLLB/);
  });

  it('modelo não baixado: mostra o comando ollama pull', () => {
    render(<TranslatorNotice status={status({ models: [], modelInstalled: false })} provider="ollama" />);
    expect(screen.getByRole('status').textContent).toMatch(/ainda não foi baixado.*ollama pull qwen2\.5:7b/);
  });

  it('NLLB escolhido: lembra da licença não comercial', () => {
    render(<TranslatorNotice status={status({ reachable: false })} provider="nllb" />);
    expect(screen.getByText(/CC-BY-NC 4\.0/)).toBeTruthy();
  });
});
