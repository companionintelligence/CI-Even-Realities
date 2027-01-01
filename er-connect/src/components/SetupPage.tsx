import { buttonVariants } from '@companionintelligence/ui';
import { BookOpen, Download, Glasses, ListChecks, Monitor } from '@companionintelligence/icons';
import * as React from 'react';
import {
  BUY_LABEL,
  BUY_URL,
  CI_SITE_URL,
  DOCS_INSTALL_URL,
  DOCS_URL,
  DOWNLOAD_LABEL,
  DOWNLOAD_URL,
  PRIVACY_URL,
  SUPPORT_URL,
  TERMS_URL,
} from '../links';

export const ANALYTICS_NOTICE = 'This site uses Google Analytics to count visits. See Privacy for details.';

const FOOTER_LINKS = [
  { href: CI_SITE_URL, label: 'Companion Intelligence' },
  { href: BUY_URL, label: BUY_LABEL },
  { href: DOWNLOAD_URL, label: DOWNLOAD_LABEL },
  { href: DOCS_URL, label: 'Docs' },
  { href: SUPPORT_URL, label: 'Support' },
  { href: PRIVACY_URL, label: 'Privacy' },
  { href: TERMS_URL, label: 'Terms' },
];

// The 404 page and the setup page share these links, including their kit variants.
export function ProductLinks() {
  return (
    <>
      <div className="product-links gap-3">
        <a className={buttonVariants({ variant: 'default' })} href={BUY_URL}>
          <Monitor aria-hidden="true" />{BUY_LABEL}
        </a>
        <a className={buttonVariants({ variant: 'outline' })} href={DOWNLOAD_URL}>
          <Download aria-hidden="true" />{DOWNLOAD_LABEL}
        </a>
      </div>
      <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
        Companion Core is a private, cloud-free AI lab. Companion Hub turns any computer into a home AI hub.
      </p>
    </>
  );
}

interface SetupPageProps {
  children?: React.ReactNode;
  help?: React.ReactNode;
  helpError?: React.ReactNode;
  analytics?: string;
}

// Vite also renders this frame at build time. The static guide works with scripts
// blocked, then the interactive stepper takes its place when React starts.
export function SetupPage({ children, help, helpError, analytics }: SetupPageProps) {
  return (
    <div className="ci-page">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:text-primary-foreground">
        Skip to main content
      </a>
      <header className="flex items-center justify-between gap-2 border-b border-hairline pb-4">
        <a href={CI_SITE_URL} title="Companion Intelligence" className="-m-1 rounded-md p-1">
          <img src="/assets/ci-logo-white-banner.svg" width={139} height={44} alt="Companion Intelligence" className="ci-logo" />
        </a>
        <nav aria-label="Page" className="flex items-center gap-1">
          {help}
          <a className={buttonVariants({ variant: 'default', size: 'sm' })} href={DOCS_URL}>
            <BookOpen aria-hidden="true" />Docs
          </a>
        </nav>
      </header>

      {helpError}
      <main id="main" tabIndex={-1} className="setup-layout focus:outline-none">
        <div className="flex min-w-0 flex-col gap-4">
          <p className="flex items-center gap-ci-icon-gap text-label text-primary uppercase">
            <Glasses aria-hidden="true" className="size-ci-icon-size-lg" />
            CI Companion
          </p>
          <h1 className="text-display text-balance">
            Talk to any AI through your <span className="inline-block text-primary">Even Realities G2</span>
          </h1>
          <p className="max-w-md text-lede text-pretty text-muted-foreground">
            Set up CI Companion, sign in and connect your glasses to your AI.
          </p>
          <ProductLinks />
        </div>
        {children ?? (
          <section className="setup-panel rounded-lg border border-hairline bg-card" aria-labelledby="steps-title">
            <h2 id="steps-title" className="setup-title text-card-title">
              <ListChecks aria-hidden="true" />Set up in three steps
            </h2>
            <ol className="mt-4 list-decimal space-y-3 pl-5 text-sm leading-relaxed">
              <li>
                <strong>Install.</strong> CI Companion for Even Realities G2 is a developer preview with no public download or store listing yet. If you have access, follow the{' '}
                <a className="underline" href={DOCS_INSTALL_URL}>install steps in the docs</a>.
              </li>
              <li><strong>Connect.</strong> Sign in with Companion Intelligence, then enter the address of your Companion Hub.</li>
              <li><strong>Talk.</strong> Long-press the G2 touchbar or tap the mic in the app to ask a question. The answer streams onto the HUD.</li>
            </ol>
            <p className="mt-4 text-sm text-muted-foreground">
              Setup and sign-in require JavaScript. You can still read the{' '}
              <a className="underline" href={DOCS_URL}>CI Companion docs</a>.
            </p>
          </section>
        )}
      </main>

      <footer className="border-t border-hairline pt-3 text-xs text-muted-foreground">
        <nav aria-label="Companion Intelligence" className="flex flex-wrap items-center justify-center">
          {FOOTER_LINKS.map((link) => (
            <a key={link.href} className="inline-flex min-h-11 items-center rounded-md px-2.5 underline-offset-4 hover:text-foreground hover:underline" href={link.href}>
              {link.label}
            </a>
          ))}
        </nav>
        {analytics ? (
          <p className="mt-2 text-center">{analytics}</p>
        ) : null}
      </footer>
    </div>
  );
}
