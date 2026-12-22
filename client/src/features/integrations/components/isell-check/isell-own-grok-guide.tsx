import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp, Mail, Sparkles } from "lucide-react";
import { OWN_VAULT_ENTRY_NAME, TRAVANA_SUPPORT_EMAIL, mcpUrl, ownGrokPrompt, requestPlatformMailto } from "@/features/isell-check";
import { BTN_AMBER, BTN_OUTLINE_SMALL, LINK_AMBER, PAGE_CARD } from "../page-classes";
import { CopyField } from "./copy-field";

interface Props {
  /** Grok Bot has signed in with a working token at least once. Until then the guide is open. */
  connected: boolean;
}

interface Step {
  title: string;
  body: ReactNode;
}

/**
 * A plain-English, step-by-step guide for connecting the agency's own Grok Bot, aimed at someone who is not technical.
 * It leads with the easier choice: ask Travana to run the check with Travana's own Grok Bot.
 */
export function IsellOwnGrokGuide({ connected }: Props) {
  const [open, setOpen] = useState(!connected);
  const origin = typeof window === "undefined" ? "" : window.location.origin;

  if (connected && !open) {
    return (
      <div className="flex flex-wrap items-center gap-3" data-testid="isell-guide-collapsed">
        <span className="rounded-full bg-[#D1FAE5] px-2.5 py-1 text-[12px] font-semibold text-[#047857]">Grok Bot is connected</span>
        <button type="button" className={`${LINK_AMBER} inline-flex items-center gap-1`} onClick={() => setOpen(true)} data-testid="button-isell-guide-open">
          Show the setup guide <ChevronDown className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  const steps: Step[] = [
    {
      title: "Check you have what you need",
      body: (
        <ul className="m-0 flex list-disc flex-col gap-1 pl-5">
          <li>A Grok Bot account that can use connectors and routines.</li>
          <li>Your agency&apos;s iSell username and password.</li>
          <li>About 15 minutes. Keep this page open in one tab and Grok Bot in another.</li>
        </ul>
      ),
    },
    {
      title: "Save your iSell login in Grok Bot's vault",
      body: (
        <>
          <p className="m-0">
            In Grok Bot, open the vault (where it keeps passwords safely) and add a new entry. Call it exactly <strong>{OWN_VAULT_ENTRY_NAME}</strong> and put your
            iSell username and password in it.
          </p>
          <p className="m-0 mt-1 text-[#92400E]">Never type your iSell password into Travana, into a chat or into the prompt. Only into Grok Bot&apos;s vault.</p>
        </>
      ),
    },
    {
      title: "Create a Travana token",
      body: (
        <p className="m-0">
          Further down this page, in the <strong>Access tokens</strong> box, type a name such as <em>Grok Bot</em> and press <strong>Create token</strong>. Press{" "}
          <strong>Copy</strong> straight away and keep it somewhere safe for the next step. It is shown only once.
        </p>
      ),
    },
    {
      title: "Add Travana as a connector in Grok Bot",
      body: (
        <>
          <p className="m-0">
            In Grok Bot, find <strong>Connectors</strong> and add a new <strong>custom</strong> connector of the type <strong>Remote HTTPS</strong> (sometimes called
            &quot;remote MCP&quot;). Fill it in like this:
          </p>
          <ul className="m-0 mt-2 flex list-disc flex-col gap-1 pl-5">
            <li>
              Name: <strong>Travana</strong>
            </li>
            <li>Address (URL): the one below</li>
            <li>
              Add a header. Header name: <strong>Authorization</strong>. Header value: the word <strong>Bearer</strong>, one space, then the token you copied (for
              example <code className="text-[12px]">Bearer trv_abc123…</code>).
            </li>
            <li>If it asks about sign-in or OAuth, choose none. The header is all it needs.</li>
          </ul>
          <div className="mt-3">
            <CopyField label="Connector address" value={mcpUrl(origin)} testId="isell-guide-mcp-url" />
          </div>
        </>
      ),
    },
    {
      title: "Create the routine and paste the prompt",
      body: (
        <>
          <p className="m-0">
            In Grok Bot, create a new <strong>routine</strong> (an automation). Choose <strong>Webhook</strong> as the way it starts, and turn on the{" "}
            <strong>Travana</strong> connector for it. Then copy the prompt below and paste it, unchanged, as the routine&apos;s instructions. Save the routine.
          </p>
          <div className="mt-3">
            <CopyField label="Prompt for the Grok routine" value={ownGrokPrompt()} testId="isell-guide-prompt" multiline />
          </div>
        </>
      ),
    },
    {
      title: "Link the routine to Travana",
      body: (
        <p className="m-0">
          The saved routine shows a <strong>Webhook URL</strong> and a <strong>Webhook key</strong>. In the <strong>Daily trigger</strong> box further down this page,
          paste the Webhook URL into <em>Webhook URL</em> and the Webhook key into <em>Signing secret</em>. Switch on <strong>Call Grok automatically</strong>, press{" "}
          <strong>Save</strong>, then press <strong>Send test</strong>. You should see &quot;Test delivered&quot;.
        </p>
      ),
    },
    {
      title: "Try it on one booking",
      body: (
        <p className="m-0">
          Open any booking that has a HAY number and press <strong>Check iSell now</strong> in its Costings. After a few minutes, iSell&apos;s deposit and balance
          appear there. Once Grok Bot has signed in, this guide folds away and the box above shows <em>Grok Bot is connected</em>.
        </p>
      ),
    },
  ];

  return (
    <section className={`${PAGE_CARD} flex flex-col gap-5 p-[22px]`} data-testid="isell-own-grok-guide">
      <div
        className="flex flex-wrap items-center gap-4 rounded-[14px] border-2 border-[#F59E0B] bg-[#FFFBEB] p-4"
        data-testid="isell-guide-request-platform"
      >
        <Sparkles className="h-6 w-6 shrink-0 text-[#B45309]" aria-hidden />
        <div className="min-w-0 flex-[1_1_280px]">
          <p className="m-0 text-[15px] font-bold text-[#1F2D44]">Rather not set this up yourself? Travana can do it for you.</p>
          <p className="m-0 mt-1 text-[13px] text-[#4B5563]">
            Ask for <strong>Travana&apos;s own Grok Bot</strong>: we connect iSell for your agency and look after it, and you skip every step below. Our team will
            tell you how to send your iSell login privately. Never put the password in an email or a chat.
          </p>
        </div>
        <a href={requestPlatformMailto()} className={`${BTN_AMBER} inline-flex items-center gap-2 no-underline`} data-testid="button-isell-request-platform">
          <Mail className="h-4 w-4" /> Request Travana&apos;s Grok Bot
        </a>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="m-0 text-[15px] font-semibold">Or connect your own Grok Bot: step by step</h3>
          <p className="m-0 mt-1 text-[13px] text-[#4B5563]">No technical knowledge needed. Follow the steps in order; each one says exactly what to click and what to paste.</p>
        </div>
        {connected ? (
          <button type="button" className={`${BTN_OUTLINE_SMALL} inline-flex items-center gap-1.5`} onClick={() => setOpen(false)} data-testid="button-isell-guide-close">
            Hide guide <ChevronUp className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>

      <ol className="m-0 flex list-none flex-col gap-4 p-0" data-testid="isell-guide-steps">
        {steps.map((step, i) => (
          <li key={step.title} className="flex gap-3">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#1F2D44] text-[13px] font-bold text-white" aria-hidden>
              {i + 1}
            </span>
            <div className="min-w-0 flex-1 text-[13px] text-[#1F2937]">
              <p className="m-0 mb-1 text-[14px] font-semibold">{step.title}</p>
              {step.body}
            </div>
          </li>
        ))}
      </ol>

      <div className="flex flex-col gap-1 rounded-[14px] bg-[#F8FAFC] p-4 text-[13px] text-[#1F2937]" data-testid="isell-guide-help">
        <p className="m-0 font-semibold">If something doesn&apos;t work</p>
        <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-[#4B5563]">
          <li>The token says &quot;never used&quot;: check the header value starts with Bearer and a space, and that the whole token was pasted.</li>
          <li>Send test failed: paste the routine&apos;s Webhook key into Signing secret again and press Save.</li>
          <li>Grok says iSell asked for a code or a captcha: log into iSell yourself once, then try again.</li>
          <li>
            Still stuck? Email{" "}
            <a href={requestPlatformMailto()} className="font-semibold text-[#B45309] underline">
              {TRAVANA_SUPPORT_EMAIL}
            </a>{" "}
            and ask for Travana&apos;s Grok Bot instead.
          </li>
        </ul>
      </div>
    </section>
  );
}
