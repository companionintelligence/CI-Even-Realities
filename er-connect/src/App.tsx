import {
  Badge,
  Button,
  buttonVariants,
  Card,
  CardContent,
  StatusPill,
  Input,
  Label,
  Stepper,
  StepTriggerList,
  StepTrigger,
  StepContent,
} from '@companionintelligence/ui';
import {
  ArrowRight,
  BookOpen,
  CircleHelp,
  Glasses,
  Link2,
  ListChecks,
  LogIn,
  LogOut,
  MessageCircle,
  Mic,
  Server,
} from '@companionintelligence/icons';
import { ANALYTICS_NOTICE, SetupPage } from './components/SetupPage';
import { useCallback, useState, type ComponentType, type FormEvent } from 'react';
import { returnedFromSignIn, useConnect } from './auth/useConnect';
import type { HelpDialogProps } from './components/HelpDialog';
import {
  BUY_LABEL,
  BUY_URL,
  DISCORD_URL,
  DOCS_INSTALL_URL,
  DOCS_URL,
  DOWNLOAD_LABEL,
  DOWNLOAD_URL,
} from './links';

// The Help dialog (Dialog, Tabs, Accordion and two screenshots) is
// only needed once someone opens it, so it is fetched on demand. This page also
// loads in restrictive webviews: keep the first paint small.
const loadHelp = () => import('./components/HelpDialog');

const STEPS = [
  { title: 'Install', icon: Glasses },
  { title: 'Connect', icon: Link2 },
  { title: 'Talk', icon: Mic },
];

export function App() {
  const connect = useConnect();
  // Coming back from the sign-in service, land on the Connect step: that is where
  // the signed-in state (or the error) is shown.
  const [step, setStep] = useState(returnedFromSignIn ? 1 : 0);
  const [helpOpen, setHelpOpen] = useState(false);
  const [Help, setHelp] = useState<ComponentType<HelpDialogProps> | null>(null);
  const [helpFailed, setHelpFailed] = useState(false);

  const preloadHelp = useCallback(() => {
    loadHelp().catch(() => {});
  }, []);

  const openHelp = useCallback(() => {
    setHelpFailed(false);
    if (Help) {
      setHelpOpen(true);
      return;
    }
    loadHelp()
      .then((m) => {
        setHelp(() => m.HelpDialog);
        setHelpOpen(true);
      })
      .catch(() => setHelpFailed(true));
  }, [Help]);

  const onHubSubmit = (event: FormEvent) => {
    event.preventDefault();
    connect.runConnect();
  };

  return (
    <>
      <SetupPage
        analytics={__GA_ENABLED__ ? ANALYTICS_NOTICE : undefined}
        help={
          <Button variant="ghost" size="sm" aria-haspopup="dialog" onClick={openHelp} onPointerEnter={preloadHelp} onFocus={preloadHelp}>
            <CircleHelp aria-hidden="true" />Help
          </Button>
        }
        helpError={helpFailed ? (
          <p role="status" className="rounded-md border border-hairline bg-card p-3 text-sm text-muted-foreground">
            Help couldn&apos;t load. Check your connection, or read the same information in the{' '}
            <a className="underline" href={DOCS_URL}>docs</a>.
          </p>
        ) : null}
      >
        <Card>
          <CardContent className="setup-panel">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
              <h2 className="setup-title text-card-title">
                <ListChecks aria-hidden="true" />Glasses setup
              </h2>
              <span className="text-xs text-muted-foreground" aria-live="polite">
                <span className="sr-only">{STEPS[step].title}, </span>
                Step {step + 1} of {STEPS.length}
              </span>
            </div>
            <Stepper currentStep={step}>
              <StepTriggerList className="mb-5 grid grid-cols-3 gap-2 border-b border-hairline pb-5">
                {STEPS.map(({ title, icon: Icon }, index) => (
                  <StepTrigger
                    key={title}
                    step={index}
                    title={title}
                    icon={step <= index ? <Icon aria-hidden="true" className="size-ci-icon-size-lg" /> : undefined}
                    onStepChange={setStep}
                    alwaysClickable
                  />
                ))}
              </StepTriggerList>

              <StepContent step={0}>
                <div className="flex flex-col gap-4">
                  <div>
                    <Badge variant="secondary" className="bg-muted text-primary">Developer preview</Badge>
                    <h3 className="mt-3 text-card-title">Not in the Even Hub store yet</h3>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                      CI Companion for glasses has no public download yet. If you have preview access,
                      follow the install steps. You can request access on Discord.
                    </p>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                      Download Companion is for Companion Hub, a separate app.
                    </p>
                  </div>
                  <div className="setup-links grid gap-2">
                    <a className={buttonVariants({ variant: 'outline', size: 'sm' })} href={DOCS_INSTALL_URL}>
                      <BookOpen aria-hidden="true" />Read the install steps
                    </a>
                    <a className={buttonVariants({ variant: 'outline', size: 'sm' })} href={DISCORD_URL}>
                      <MessageCircle aria-hidden="true" />Ask for access on Discord
                    </a>
                  </div>
                  <Button onClick={() => setStep(1)}>
                    Next: connect a backend <ArrowRight aria-hidden="true" />
                  </Button>
                </div>
              </StepContent>

              <StepContent step={1}>
                <div className="flex flex-col gap-4">
                  <div>
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold">Sign in</h3>
                      {connect.identity ? (
                        <StatusPill showIcon className="h-auto max-w-full whitespace-normal break-all" status="success" label={connect.identity.name ?? 'Signed in'} />
                      ) : null}
                    </div>
                    {connect.identity ? (
                      <Button variant="outline" size="sm" onClick={connect.signOut}>
                        <LogOut aria-hidden="true" />Sign out
                      </Button>
                    ) : (
                      <Button className="w-full whitespace-normal" disabled={connect.signinBusy} onClick={connect.signIn}>
                        <LogIn aria-hidden="true" />Sign in with Companion Intelligence
                      </Button>
                    )}
                    {connect.signinError ? (
                      <p role="alert" className="mt-2 text-xs text-destructive">
                        {connect.signinError}
                      </p>
                    ) : (
                      <p className="mt-2 text-xs text-muted-foreground">
                        Sign in with your CI Account. Your Companion Hub address below is
                        remembered in this browser.
                      </p>
                    )}
                  </div>

                  <form onSubmit={onHubSubmit} noValidate>
                    <Label htmlFor="hub-host" className="mb-2 flex items-center gap-ci-icon-gap text-sm font-semibold">
                      <Server aria-hidden="true" className="size-ci-icon-size shrink-0 text-primary" />Companion Hub address
                    </Label>
                    <div className="hub-address flex flex-wrap gap-2">
                      <Input
                        className="flex-1"
                        id="hub-host"
                        name="hub-host"
                        value={connect.hubUrl}
                        onChange={(e) => connect.setHubUrl(e.target.value)}
                        placeholder="ci-hub.local or 192.168.1.50"
                        inputMode="url"
                        autoCapitalize="off"
                        autoCorrect="off"
                        autoComplete="off"
                        enterKeyHint="go"
                        spellCheck={false}
                      />
                      <Button type="submit" variant="outline">
                        <Link2 aria-hidden="true" />Connect
                      </Button>
                    </div>
                    {connect.connectMessage ? (
                      <div className="mt-2">
                        <StatusPill
                          showIcon
                          className="h-auto max-w-full whitespace-normal break-all text-left"
                          status={
                            connect.connectStatus === 'ok'
                              ? 'success'
                              : connect.connectStatus === 'error'
                                ? 'destructive'
                                : 'info'
                          }
                          label={connect.connectMessage}
                        />
                        {connect.connectStatus === 'unverified' ? (
                          <p className="mt-2 text-xs text-muted-foreground">
                            Browsers can&apos;t test a plain-http host from this page — that&apos;s
                            expected. Open CI Companion in the Even app and tap{' '}
                            <strong>Quick connect</strong> to finish.
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                    <p className="mt-3 flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                      <span>No Companion Hub yet?</span>
                      <a className="underline py-1" href={BUY_URL}>
                        {BUY_LABEL}
                      </a>
                      <a className="underline py-1" href={DOWNLOAD_URL}>
                        {DOWNLOAD_LABEL}
                      </a>
                    </p>
                  </form>

                  <Button variant={connect.identity ? 'default' : 'outline'} onClick={() => setStep(2)}>
                    Next: start talking <ArrowRight aria-hidden="true" />
                  </Button>
                </div>
              </StepContent>

              <StepContent step={2}>
                <div className="flex flex-col gap-3 text-sm leading-relaxed">
                  <h3 className="text-card-title">Ask your first question</h3>
                  <p>
                    Long-press the G2 touchbar (or tap the mic in-app) to ask a question. The
                    answer streams onto the HUD as it arrives.
                  </p>
                  <p className="text-muted-foreground">
                    <strong className="text-foreground">Ring:</strong> tap = next page / deny
                    prompt · double-tap = clear conversation / approve prompt.
                  </p>
                </div>
              </StepContent>
            </Stepper>
          </CardContent>
        </Card>
      </SetupPage>

      {Help ? <Help open={helpOpen} onOpenChange={setHelpOpen} /> : null}
    </>
  );
}
