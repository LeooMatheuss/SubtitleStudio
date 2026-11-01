import type { SettingsRepository } from '../../database/types.js';
import { DEFAULT_SETTINGS, settingsSchema, type AppSettings } from './schema.js';

const KEY = 'app_settings';

export class SettingsService {
  constructor(private readonly repo: SettingsRepository) {}

  get(): AppSettings {
    const stored = this.repo.get<unknown>(KEY);
    const parsed = settingsSchema.safeParse(stored ?? {});
    return parsed.success ? parsed.data : DEFAULT_SETTINGS;
  }

  update(patch: unknown): AppSettings {
    const current = this.get();
    const merged = deepMerge(current as unknown as Record<string, unknown>, (patch ?? {}) as Record<string, unknown>);
    const parsed = settingsSchema.parse(merged);
    this.repo.set(KEY, parsed);
    return parsed;
  }
}

function deepMerge(base: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown> {
  const out = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && typeof out[k] === 'object' && out[k] !== null) {
      out[k] = deepMerge(out[k] as Record<string, unknown>, v as Record<string, unknown>);
    } else if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}
