import { badRequest } from '../../utils/errors.js';

/** NLLB-200: licença CC-BY-NC 4.0 — proíbe uso comercial (LIC-001). */
export const NONCOMMERCIAL_DISABLED_MESSAGE =
  'O NLLB-200 tem licença CC-BY-NC 4.0 (só uso não comercial) e está desativado neste servidor ' +
  '(ALLOW_NONCOMMERCIAL_MODELS=false). Use o Ollama.';

export function assertProviderAllowed(provider: string | undefined, allowNonCommercial: boolean): void {
  if (provider === 'nllb' && !allowNonCommercial) throw badRequest(NONCOMMERCIAL_DISABLED_MESSAGE, 'noncommercial_disabled');
}
