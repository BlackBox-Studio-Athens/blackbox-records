import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const source = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const css = source('../styles/global.css');
const internalPageHero = source('../components/InternalPageHero.astro');
const servicesPage = source('./services/index.astro');
const storeCollectionPage = source('../layouts/StoreCollectionPage.astro');

function cssRule(selector: string) {
  const match = new RegExp(`\\${selector}\\s*\\{([^}]*)\\}`).exec(css);
  expect(match, `Missing ${selector} CSS rule`).not.toBeNull();
  return match?.[1] ?? '';
}

describe('section page identity', () => {
  it('keeps shared title typography in the internal page hero rule', () => {
    expect(cssRule('.internal-page-hero__title')).toMatch(
      /font-family:\s*var\(--font-display-brand\);[\s\S]*font-size:\s*clamp\(2\.35rem, 8\.5vw, 4\.15rem\);[\s\S]*line-height:\s*0\.98;[\s\S]*letter-spacing:\s*0\.035em;[\s\S]*text-wrap:\s*balance;/,
    );
  });

  it('wires every shared hero through duplicate-label resolution', () => {
    expect(internalPageHero).toContain("import { resolveSupportingLabel } from '@/lib/page-identity';");
    expect(internalPageHero).toContain('const resolvedSectionLabel = resolveSupportingLabel(sectionLabel, title);');
    expect(internalPageHero).toContain('resolvedSectionLabel &&');
    expect(internalPageHero).toContain('{resolvedSectionLabel}');
  });

  it('gives every Store category one visually hidden H1, as on Releases', () => {
    expect(storeCollectionPage.match(/<h1\b/g)).toHaveLength(1);
    expect(storeCollectionPage).toContain('<h1 class="sr-only">{category.heading}</h1>');
    expect(storeCollectionPage).not.toContain('InternalPageHero');
    // The canonical metadata title is unchanged.
    expect(storeCollectionPage).toContain('pageTitle={category.title}');
  });

  it('keeps Services on the shared title class', () => {
    expect(servicesPage).toMatch(
      /<p class="services-page-intro__eyebrow">What We Do<\/p>[\s\S]*?<h1\s+class:list=\{\[\s*'services-page-intro__title internal-page-hero__title',\s*publicTitleClass\(servicesContent\.hero\.title\),?\s*\]\}\s*lang=\{publicTitleLang\(servicesContent\.hero\.title\)\}\s*>\s*\{servicesContent\.hero\.title\}\s*<\/h1>/,
    );
  });

  it('describes the Artists and Releases indexes with the label identity, as About does', () => {
    for (const page of [source('./artists/index.astro'), source('./releases/index.astro')]) {
      expect(page).toContain("import { getLabelSettings } from '@/lib/site-data';");
      expect(page).toMatch(
        /pageDescription=\{`[^`]*\$\{labelSettings\.label_name\}, the independent record label in \$\{labelSettings\.location\.locality\}, \$\{labelSettings\.location\.country\}\.[^`]+`\}/,
      );
    }
    expect(source('./artists/index.astro')).not.toContain('pageDescription="Artists roster."');
    expect(source('./releases/index.astro')).not.toContain('pageDescription="Releases and label catalog."');
  });

  it('prevents custom title rules from owning shared typography', () => {
    expect(cssRule('.services-page-intro__title')).not.toMatch(
      /(?:font-family|font-size|line-height|letter-spacing|text-wrap|overflow-wrap)\s*:/,
    );
  });
});
