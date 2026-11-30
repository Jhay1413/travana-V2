import type { ScraperConfig } from '../scraper-engine.types';
import type { ExtractionSpec } from './extraction.types';

// Applies config.specDefaults to a spec generated from a first capture. The
// declared package type is authoritative (it is the supplier's own declaration,
// not a guess from one page); declared constants win over generated ones.
export function applySpecDefaults(spec: ExtractionSpec, defaults: ScraperConfig['specDefaults']): ExtractionSpec {
  if (!defaults) return spec;
  return {
    ...spec,
    ...(defaults.packageType ? { packageType: defaults.packageType } : {}),
    ...(defaults.constants ? { constants: { ...spec.constants, ...defaults.constants } } : {}),
  };
}
