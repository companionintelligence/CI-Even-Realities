import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
  Button,
} from '@companionintelligence/ui';
import { CircleHelp, Copy, Images, LifeBuoy, Server, SlidersHorizontal } from '@companionintelligence/icons';
import { DISCORD_URL, DOCS_TROUBLESHOOTING_URL, DOCS_URL, SUPPORT_URL } from '../links';

const HELP_TABS = [
  { value: 'how', label: 'How it works', icon: CircleHelp },
  { value: 'shots', label: 'Screenshots', icon: Images },
  { value: 'manual', label: 'Manual config', icon: SlidersHorizontal },
  { value: 'backends', label: 'Backends', icon: Server },
  { value: 'trouble', label: 'Troubleshooting', icon: LifeBuoy },
];

const LINK = 'rounded-sm text-primary underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export interface HelpDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const BACKEND_KINDS = [
  { kind: 'openai', desc: 'Any OpenAI-compatible URL — OpenAI, Anthropic, Gemini, etc. Hub optional.' },
  { kind: 'local-llm', desc: 'Ollama / vLLM / llama.cpp on your LAN — Hermes, Llama, Qwen…' },
  { kind: 'claude-cli', desc: 'agent-hub spawning Claude Code — supports permission prompts, ring-approved.' },
  { kind: 'codex-cli', desc: 'agent-hub spawning Codex CLI — same permission-prompt flow as Claude.' },
  { kind: 'openclaw', desc: 'agent-hub forwarding to an OpenClaw Gateway.' },
  { kind: 'memory', desc: 'Recalls from Companion Memory and streams the block back.' },
];

const MANUAL_CONFIG = [
  { field: 'Backend URL', value: 'http://localhost:8080' },
  { field: 'API Key', value: 'ci-local-key' },
  { field: 'Model', value: 'ci-companion' },
  { field: 'API Mode', value: 'auto — probes the server, or force completions / responses' },
];

export function HelpDialog({ open, onOpenChange }: HelpDialogProps) {
  const [notice, setNotice] = useState('');
  async function copy(field: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setNotice(`Copied ${field}.`);
    } catch {
      setNotice(`Select the ${field} text to copy it manually.`);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="xl" className="help-dialog sm:max-w-3xl rounded-lg max-h-[90dvh] w-[calc(100vw-2rem)] gap-0 overflow-hidden border-hairline p-0">
        <DialogHeader className="help-inset border-b border-hairline py-4">
          <DialogTitle>Help</DialogTitle>
          <DialogDescription className="sr-only">
            How CI Companion works, screenshots, manual setup, backend kinds and troubleshooting.
          </DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="how" className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="help-inset pt-3">
            {/* Wraps on a phone instead of scrolling sideways and clipping the last tabs. */}
            <TabsList className="grid h-auto w-full grid-cols-2 min-[800px]:flex">
              {HELP_TABS.map(({ value, label, icon: Icon }) => (
                <TabsTrigger key={value} className="h-9 px-1 text-xs last:col-span-2" value={value}>
                  <Icon aria-hidden="true" className="max-[360px]:hidden" />{label}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>

          <div className="help-inset min-h-0 max-h-[65dvh] overflow-y-auto py-4">
            <TabsContent value="how" className="mt-0 space-y-3 text-sm [overflow-wrap:anywhere]">
              <p className="text-muted-foreground">
                One glasses app, one wire contract — the backend you pick is a swap, not a
                rewrite.
              </p>
              <ol className="ml-4 list-decimal space-y-1.5 text-sm">
                <li>The G2's BLE mic captures your voice; the phone app transcribes it.</li>
                <li>
                  The app sends your question to whichever backend you picked in Settings — a
                  direct OpenAI-compatible URL, or your Companion Hub via <code>agent-hub</code>.
                </li>
                <li>
                  Your AI (Ollama, Claude Code, Codex, OpenClaw, OpenAI, or Companion Memory)
                  streams a reply back.
                </li>
                <li>The reply is paginated onto the G2's MicroLED HUD as it arrives.</li>
              </ol>
            </TabsContent>

            <TabsContent value="shots" className="mt-0 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <figure className="text-center">
                <img
                  src="/assets/screenshot-chat.webp"
                  alt="CI Companion Chat tab — quick-prompt chips, glasses-display preview, and mic dock"
                  width={600}
                  height={772}
                  className="mx-auto mb-2 h-auto w-full max-w-[16rem] rounded-lg border border-border"
                  loading="lazy"
                  decoding="async"
                />
                <figcaption className="text-xs text-muted-foreground">
                  Chat — quick prompts, live glasses preview, mic dock
                </figcaption>
              </figure>
              <figure className="text-center">
                <img
                  src="/assets/screenshot-settings.webp"
                  alt="CI Companion Settings tab — Backend Kind picker"
                  width={600}
                  height={772}
                  className="mx-auto mb-2 h-auto w-full max-w-[16rem] rounded-lg border border-border"
                  loading="lazy"
                  decoding="async"
                />
                <figcaption className="text-xs text-muted-foreground">
                  Settings — pick a Backend Kind, then set its URL
                </figcaption>
              </figure>
            </TabsContent>

            <TabsContent value="manual" className="mt-0 space-y-3 text-sm [overflow-wrap:anywhere]">
              <p className="text-muted-foreground">
                Default settings for an OpenAI-compatible endpoint without Companion Hub.
              </p>
              <p role="status" className="text-sm text-primary">{notice}</p>
              <dl className="divide-y divide-hairline">
                {MANUAL_CONFIG.map(({ field, value }) => (
                  <div key={field} className="grid items-center gap-1 py-3 sm:grid-cols-[7rem_1fr]">
                    <dt className="font-semibold">{field}</dt>
                    <dd className="flex min-w-0 items-center justify-between gap-2">
                      <code className="text-xs [overflow-wrap:anywhere]">{value}</code>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="min-h-11 min-w-11 shrink-0 px-2"
                        aria-label={`Copy ${field}`}
                        onClick={() => copy(field, value)}
                      >
                        <Copy aria-hidden="true" /><span className="max-[380px]:sr-only">Copy</span>
                      </Button>
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="text-xs text-muted-foreground">
                Running the companion <code>agent-hub</code> instead (Claude Code, Codex CLI, or
                OpenClaw)? Point Backend URL at its address (default port <code>8787</code>) and
                pick the matching Backend Kind in Settings.
              </p>
            </TabsContent>

            <TabsContent value="backends" className="mt-0 space-y-2 text-sm">
              <p className="text-muted-foreground">
                The app speaks one OpenAI-compatible wire; the Backend Kind tells it what to
                expect on the other end.
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {BACKEND_KINDS.map((b) => (
                  <div key={b.kind} className="rounded-md border border-hairline bg-card p-3">
                    <div className="font-mono text-xs font-bold text-primary">{b.kind}</div>
                    <div className="mt-1 text-xs text-muted-foreground">{b.desc}</div>
                  </div>
                ))}
              </div>
            </TabsContent>

            <TabsContent value="trouble" className="mt-0">
              <Accordion type="single" collapsible>
                <AccordionItem value="browser-mode">
                  <AccordionTrigger>"Running in browser mode"</AccordionTrigger>
                  <AccordionContent>
                    The app only gets glasses-BLE features inside the Even Hub app or its
                    simulator. Chat, settings, and AI requests still work in a plain browser —
                    only the HUD mirror is unavailable.
                  </AccordionContent>
                </AccordionItem>
                <AccordionItem value="no-hud">
                  <AccordionTrigger>No response on the HUD</AccordionTrigger>
                  <AccordionContent>
                    The phone webview is the source of truth — if the glasses display doesn't
                    update, check the status bar's ⚠ HUD indicator; a BLE hiccup self-clears on
                    the next send.
                  </AccordionContent>
                </AccordionItem>
                <AccordionItem value="cant-verify">
                  <AccordionTrigger>Connect says "Saved… can't test a plain-http host"</AccordionTrigger>
                  <AccordionContent>
                    That's expected, not an error. Your hub's <code>agent-hub</code> is plain{' '}
                    <code>http://host:8787</code>, and browsers won't make plain-http requests
                    from an https page, so this page can't check it. The host is saved — open CI
                    Companion in the Even app, go to Settings → CI-Hub, and tap a Quick connect
                    preset to verify the connection for real.
                  </AccordionContent>
                </AccordionItem>
              </Accordion>
              {/* Outside the accordion on purpose: these links must be in the DOM and visible
                  without expanding anything first. */}
              <p className="mt-4 text-sm text-muted-foreground">
                Still stuck? Read the{' '}
                <a href={DOCS_TROUBLESHOOTING_URL} className={LINK}>
                  troubleshooting guide
                </a>{' '}
                or the{' '}
                <a href={DOCS_URL} className={LINK}>
                  full docs
                </a>
                , contact{' '}
                <a href={SUPPORT_URL} className={LINK}>
                  Companion Intelligence support
                </a>
                , or ask in the{' '}
                <a href={DISCORD_URL} className={LINK}>
                  Discord
                </a>
                .
              </p>
            </TabsContent>
          </div>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
