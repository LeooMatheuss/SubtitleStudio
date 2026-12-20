import { AlertTriangle } from 'lucide-react';
import type { TranslationStatus } from '../services/api';

/** Opções do seletor de tradutor. O NLLB-200 só aparece se o servidor permitir uso não comercial. */
export function TranslatorOptions({ allowNonCommercial }: { allowNonCommercial: boolean }) {
  return (
    <>
      <option value="ollama">Ollama (LLM local · licença comercial)</option>
      {allowNonCommercial && <option value="nllb">NLLB-200 (offline · só uso não comercial, CC-BY-NC)</option>}
    </>
  );
}

/**
 * Aviso quando o tradutor escolhido não vai funcionar: Ollama fora do ar ou modelo não baixado.
 * `provider` é o tradutor efetivamente escolhido na tela (pode diferir do padrão salvo).
 */
export function TranslatorNotice({ status, provider }: { status: TranslationStatus | null; provider: string }) {
  if (!status) return null;
  const { ollama } = status;
  if (provider === 'nllb') {
    return (
      <p className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-300">
        <AlertTriangle size={14} className="mt-0.5 shrink-0" />
        <span>O NLLB-200 tem licença CC-BY-NC 4.0: use apenas para fins não comerciais.</span>
      </p>
    );
  }
  if (provider !== 'ollama' || (ollama.reachable && ollama.modelInstalled)) return null;
  return (
    <div role="status" className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-300">
      <AlertTriangle size={14} className="mt-0.5 shrink-0" />
      {ollama.reachable ? (
        <span>
          O modelo <b>{ollama.model}</b> ainda não foi baixado no Ollama. Rode <code className="text-amber-200">ollama pull {ollama.model}</code>{' '}
          ou escolha outro modelo nas Configurações.
        </span>
      ) : (
        <span>
          O Ollama não respondeu em <b>{ollama.url}</b>. Instale e inicie o Ollama (e rode{' '}
          <code className="text-amber-200">ollama pull {ollama.model}</code>)
          {status.allowNonCommercialModels ? ', ou use o NLLB-200 para fins não comerciais' : ''}. A tradução vai falhar até lá.
        </span>
      )}
    </div>
  );
}
