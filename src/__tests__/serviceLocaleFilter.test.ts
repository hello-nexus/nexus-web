// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import {
  ASSIST_REP_ONLY_PREFIXES,
  filterServiceLocale,
  findLeakedRepLocaleKey,
  isAssistRepOnlyKey,
  shouldExcludeFromServiceLocale,
} from '../../scripts/service-locale-filter';

const ROOT = resolve(__dirname, '../..');
const LOCALES_DIR = resolve(ROOT, 'src/locales');
const LOCALE_FILES = readdirSync(LOCALES_DIR).filter((f) => f.endsWith('.json')).sort();

function walkTsFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (entry === 'locales' || entry === 'node_modules') continue;
      walkTsFiles(full, out);
    } else if (/\.(ts|tsx)$/.test(entry) && !/\.(test|spec)\.(ts|tsx)$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

function isRepOnlySource(relPath: string): boolean {
  return (
    relPath.startsWith('src/assist/rep/') ||
    relPath.startsWith('src/assist/console/') ||
    relPath.startsWith('src/assist/viewer/') ||
    relPath.startsWith('src/assist/crypto/') ||
    relPath === 'src/assist/shared/userMessages.ts'
  );
}

describe('service locale filter (Remote Assist)', () => {
  const en = JSON.parse(readFileSync(join(LOCALES_DIR, 'en.json'), 'utf8')) as Record<string, string>;

  it('removes dead assist.dashboard.* keys from every locale file', () => {
    for (const file of LOCALE_FILES) {
      const data = JSON.parse(readFileSync(join(LOCALES_DIR, file), 'utf8')) as Record<string, string>;
      const leftover = Object.keys(data).filter((k) => k.startsWith('assist.dashboard.'));
      expect(leftover, `${file} still contains dead assist.dashboard.* keys`).toEqual([]);
    }
  });

  it('keeps all rep-only Assist keys present in every locale file for the rep site and console', () => {
    const enRepKeys = Object.keys(en).filter(isAssistRepOnlyKey);
    expect(enRepKeys.length).toBeGreaterThanOrEqual(100);
    for (const file of LOCALE_FILES) {
      const data = JSON.parse(readFileSync(join(LOCALES_DIR, file), 'utf8')) as Record<string, string>;
      const missing = enRepKeys.filter((k) => !(k in data));
      expect(missing, `${file} missing rep-only keys needed by rep site`).toEqual([]);
    }
  });

  it('strips every rep-only Assist key from the service locale while preserving customer Assist keys', () => {
    const filtered = filterServiceLocale(en);
    const leaked = Object.keys(filtered).filter((k) =>
      ASSIST_REP_ONLY_PREFIXES.some((prefix) => k.startsWith(prefix)),
    );
    expect(leaked).toEqual(['assist.error.unavailable']);

    // Customer-facing Remote Assist strings must remain intact.
    expect(filtered['assist.host.title']).toBeTruthy();
    expect(filtered['assist.prompt.headline']).toBeTruthy();
    expect(filtered['assist.chip.connected']).toBeTruthy();
    expect(filtered['assist.cobrowse.repRefused']).toBeTruthy();
  });

  it('catches any assist.* key referenced only by rep/console/viewer code', () => {
    const files = walkTsFiles(resolve(ROOT, 'src'));
    let repCode = '';
    let customerCode = '';
    for (const file of files) {
      const rel = relative(ROOT, file).replace(/\\/g, '/');
      const content = readFileSync(file, 'utf8');
      if (isRepOnlySource(rel)) repCode += '\n' + content;
      else customerCode += '\n' + content;
    }

    const assistKeys = Object.keys(en).filter((k) => k.startsWith('assist.'));
    const unexcludedRepOnly: string[] = [];
    const wronglyExcludedCustomer: string[] = [];

    for (const key of assistKeys) {
      const inCustomer = customerCode.includes(`'${key}'`) || customerCode.includes(`"${key}"`) || customerCode.includes(`\`${key}\``);
      const inRep = repCode.includes(`'${key}'`) || repCode.includes(`"${key}"`) || repCode.includes(`\`${key}\``);
      if (inCustomer && shouldExcludeFromServiceLocale(key)) {
        wronglyExcludedCustomer.push(key);
      }
      if (!inCustomer && inRep && !shouldExcludeFromServiceLocale(key)) {
        unexcludedRepOnly.push(key);
      }
    }

    expect(wronglyExcludedCustomer, 'customer assist keys wrongly excluded').toEqual([]);
    expect(unexcludedRepOnly, 'rep-only assist keys missing from service locale exclusion').toEqual([]);
  });

  it('detects any rep-only key that reaches a serialized service locale bundle', () => {
    const cleanChunk = `export default ${JSON.stringify(filterServiceLocale(en))};`;
    expect(findLeakedRepLocaleKey(cleanChunk)).toBeNull();
    expect(findLeakedRepLocaleKey('export default {"assist.rep.claim":"Claim"};')).toBe('assist.rep.');
    expect(findLeakedRepLocaleKey("export default {'assist.console.title':'Console'};")).toBe('assist.console.');
    expect(findLeakedRepLocaleKey('export default {"assist.dashboard.bannerAriaLabel":"x"};')).toBe('assist.dashboard.');
    expect(findLeakedRepLocaleKey("t('assist.error.unavailable')")).toBeNull();
    expect(findLeakedRepLocaleKey("t('assist.error.notFound')")).toBe('assist.error.');
  });

  it('strips marketing site, public auth landing, and dev-only keys from release service builds while preserving dev builds', () => {
    const releaseFiltered = filterServiceLocale(en, { devTools: false });
    const devFiltered = filterServiceLocale(en, { devTools: true });

    // Marketing site and public auth landing keys are absent in both service builds.
    expect(releaseFiltered['site.hero.title']).toBeUndefined();
    expect(releaseFiltered['auth.verify.title']).toBeUndefined();
    expect(devFiltered['site.hero.title']).toBeUndefined();
    // ServiceGatePage keys stay intact.
    expect(releaseFiltered['site.gate.backToSite']).toBeTruthy();
    expect(releaseFiltered['site.download.meta']).toBeTruthy();

    // Dev-tools-only keys are dropped from release service builds and kept in dev builds.
    expect(releaseFiltered['tools.storybook']).toBeUndefined();
    expect(releaseFiltered['storybook.title']).toBeUndefined();
    expect(releaseFiltered['store.effects.tab']).toBeUndefined();
    expect(releaseFiltered['account.effects.title']).toBeUndefined();
    expect(devFiltered['tools.storybook']).toBeTruthy();
    expect(devFiltered['storybook.title']).toBeTruthy();
    expect(devFiltered['store.effects.tab']).toBeTruthy();

    // Dead keys stay removed from every locale file.
    for (const file of LOCALE_FILES) {
      const data = JSON.parse(readFileSync(join(LOCALES_DIR, file), 'utf8')) as Record<string, string>;
      expect(Object.keys(data).filter((k) => k.startsWith('diagnostics.gpu.') || k.startsWith('benchmark.match.'))).toEqual([]);
    }
  });
});
