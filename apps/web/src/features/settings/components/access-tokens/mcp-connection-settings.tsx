import {ChevronRight, Plug} from 'lucide-react';
import {ComponentType, ReactNode, SVGProps, useState} from 'react';

import Claude from '@/assets/icons/assistants/claude';
import Cursor from '@/assets/icons/assistants/cursor';
import GitHubCopilot from '@/assets/icons/assistants/github-copilot';
import OpenAI from '@/assets/icons/assistants/openai';
import {Button} from '@/components/ui/button';
import {ToggleGroup, ToggleGroupItem} from '@/components/ui/toggle-group';

import {CodeBlock} from './code-block';

type Assistant = 'claude-code' | 'copilot' | 'codex' | 'cursor' | 'other';

/**
 * The most used assistants that take a Wisp token, most used first, each by its maker's monochrome mark (Simple Icons,
 * CC0); Other app takes a plain glyph.
 */
const ASSISTANTS: {
  value: Assistant;
  label: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
}[] = [
  {value: 'claude-code', label: 'Claude Code', icon: Claude},
  {value: 'copilot', label: 'GitHub Copilot', icon: GitHubCopilot},
  {value: 'codex', label: 'Codex', icon: OpenAI},
  {value: 'cursor', label: 'Cursor', icon: Cursor},
  {value: 'other', label: 'Other app', icon: Plug},
];

const SAVE_TOKEN = 'export WISP_TOKEN="<your token>"';

/** Cursor's entry for Wisp: the token comes from WISP_TOKEN, so no file holds it. */
const cursorServer = (url: string) => ({url, headers: {Authorization: 'Bearer ${env:WISP_TOKEN}'}});

/** Opens Cursor with Wisp ready to add (cursor.com/docs/mcp/install-links). */
const cursorInstallLink = (url: string) =>
  `cursor://anysphere.cursor-deeplink/mcp/install?name=wisp&config=${encodeURIComponent(btoa(JSON.stringify(cursorServer(url))))}`;

/** VS Code asks for the token once, hidden, and keeps it in its secret storage. */
const VS_CODE_TOKEN_INPUT = {
  type: 'promptString',
  id: 'wisp-token',
  description: 'Wisp access token',
  password: true,
};

const vsCodeServer = (url: string) => ({
  type: 'http',
  url,
  headers: {Authorization: 'Bearer ${input:wisp-token}'},
});

/** Opens VS Code with Wisp ready to add, token prompt included (VS Code's mcp/install link). */
const vsCodeInstallLink = (url: string) =>
  `vscode:mcp/install?${encodeURIComponent(JSON.stringify({name: 'wisp', ...vsCodeServer(url), inputs: [VS_CODE_TOKEN_INPUT]}))}`;

/** A one-click install that opens the assistant itself, with its mark. */
function InstallLink({
  href,
  icon: Icon,
  label,
}: {
  href: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  label: string;
}) {
  return (
    <Button asChild variant='outline' size='sm' className='max-sm:h-11'>
      <a href={href}>
        <Icon aria-hidden='true' className='size-4' />
        {label}
      </a>
    </Button>
  );
}

/** One assistant's steps after creating the token: what to paste where, with Wisp's server URL filled in. */
function assistantSteps(assistant: Assistant, url: string): {title: string; body: ReactNode}[] {
  switch (assistant) {
    case 'claude-code':
      return [
        {
          title: 'Add Wisp to Claude Code',
          body: (
            <>
              <p className='mb-3'>
                Run this once in a terminal; Claude Code in the terminal and in the Claude desktop
                app both use it. When it pauses, paste your token and press Enter.
              </p>
              <CodeBlock
                label='Command'
                code={`read -rs WISP_TOKEN\nclaude mcp add --transport http --scope user wisp ${url} \\\n  --header "Authorization: Bearer $WISP_TOKEN"`}
              />
            </>
          ),
        },
      ];
    case 'codex':
      return [
        {
          title: 'Keep your token where Codex can read it',
          body: (
            <>
              <p className='mb-3'>Add this line to your shell profile, such as ~/.zshrc.</p>
              <CodeBlock label='Shell profile' code={SAVE_TOKEN} />
            </>
          ),
        },
        {
          title: 'Add Wisp to ~/.codex/config.toml',
          body: (
            <>
              <p className='mb-3'>The Codex app, CLI and IDE extension all read this file.</p>
              <CodeBlock
                label='config.toml'
                code={`[mcp_servers.wisp]\nurl = "${url}"\nbearer_token_env_var = "WISP_TOKEN"`}
              />
            </>
          ),
        },
      ];
    case 'cursor':
      return [
        {
          title: 'Keep your token where Cursor can read it',
          body: (
            <>
              <p className='mb-3'>Add this line to your shell profile, such as ~/.zshrc.</p>
              <CodeBlock label='Shell profile' code={SAVE_TOKEN} />
            </>
          ),
        },
        {
          title: 'Add Wisp to Cursor',
          body: (
            <>
              <InstallLink href={cursorInstallLink(url)} icon={Cursor} label='Install in Cursor' />
              <p className='mt-3 mb-3'>
                Or add it to ~/.cursor/mcp.json by hand. If the file already lists servers, add the
                wisp entry to them.
              </p>
              <CodeBlock
                label='mcp.json'
                code={JSON.stringify({mcpServers: {wisp: cursorServer(url)}}, null, 2)}
              />
            </>
          ),
        },
      ];
    case 'copilot':
      return [
        {
          title: 'Add Wisp to Copilot in VS Code',
          body: (
            <>
              <InstallLink
                href={vsCodeInstallLink(url)}
                icon={GitHubCopilot}
                label='Install in VS Code'
              />
              <p className='mt-3'>When VS Code asks for your Wisp access token, paste it.</p>
              <p className='mt-3 mb-3'>Or run MCP: Open User Configuration and add this by hand.</p>
              <CodeBlock
                label='mcp.json'
                code={JSON.stringify(
                  {inputs: [VS_CODE_TOKEN_INPUT], servers: {wisp: vsCodeServer(url)}},
                  null,
                  2,
                )}
              />
            </>
          ),
        },
      ];
    case 'other':
      return [
        {
          title: 'Add Wisp as an MCP server',
          body: (
            <>
              <p className='mb-3'>Choose the Streamable HTTP transport.</p>
              <CodeBlock label='Server URL' code={url} />
            </>
          ),
        },
        {
          title: 'Sign in with your token',
          body: (
            <>
              <p className='mb-3'>
                Choose Bearer token and paste your token, or send it in this header.
              </p>
              <CodeBlock label='Header' code='Authorization: Bearer <your token>' />
            </>
          ),
        },
      ];
  }
}

export function McpConnectionSettings({
  onCreate,
}: {
  onCreate: (event: React.MouseEvent<HTMLElement>) => void;
}) {
  const [assistant, setAssistant] = useState<Assistant>('claude-code');
  const serverUrl = new URL(
    `${import.meta.env.VITE_API_URL.replace(/\/+$/, '')}/mcp`,
    window.location.origin,
  ).href;
  const steps = [
    {
      title: 'Create an access token',
      body: (
        <>
          <Button variant='outline' size='sm' onClick={onCreate} className='mt-2 max-sm:h-11'>
            Create token
          </Button>
        </>
      ),
    },
    ...assistantSteps(assistant, serverUrl),
  ];

  return (
    // Closed until asked for: the steps are needed once per assistant, the tokens above every visit.
    <details
      className='group overflow-hidden rounded-lg border bg-card'
      data-testid='mcp-connection'
    >
      <summary className='flex min-h-16 cursor-pointer touch-manipulation list-none items-center gap-3 px-4 py-3 text-body font-medium transition-colors hover:bg-sunk focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden'>
        <ChevronRight
          aria-hidden='true'
          className='size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90'
        />
        How to connect an AI assistant
      </summary>
      <div className='space-y-3 border-t p-4'>
        <p className='text-body-small text-muted-foreground'>
          Choose your assistant; any that accepts an access token works.
        </p>
        {/* Logo tiles, 3 across on phones and one row from md; the chosen one in the pick lists' selection tint. */}
        <ToggleGroup
          type='single'
          value={assistant}
          onValueChange={(next) => next && setAssistant(next as Assistant)}
          aria-label='Your assistant'
          className='grid grid-cols-3 items-stretch gap-2 md:grid-cols-5'
        >
          {ASSISTANTS.map((item) => (
            <ToggleGroupItem
              key={item.value}
              value={item.value}
              className='h-auto min-h-18 touch-manipulation flex-col gap-1.5 border bg-background px-1.5 py-3 text-center text-body-small leading-tight hover:bg-accent hover:text-foreground active:bg-accent data-[state=on]:border-selection-hover data-[state=on]:bg-selection data-[state=on]:text-foreground data-[state=on]:hover:bg-selection-hover [&_svg]:size-6'
            >
              <item.icon aria-hidden='true' />
              {item.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <ol aria-label='Connection steps' className='divide-y border-t'>
        {steps.map((step, index) => (
          <Step key={`${assistant}-${index}`} number={index + 1} title={step.title}>
            {step.body}
          </Step>
        ))}
      </ol>
    </details>
  );
}

function Step({number, title, children}: {number: number; title: string; children: ReactNode}) {
  return (
    <li className='grid grid-cols-[auto_minmax(0,1fr)] gap-3 p-4'>
      <span
        aria-hidden='true'
        className='grid size-6 place-items-center rounded-full bg-muted numeric text-label'
      >
        {number}
      </span>
      <div className='min-w-0 text-body-small text-muted-foreground'>
        <h3 className='mb-1 text-body font-medium text-foreground'>{title}</h3>
        {children}
      </div>
    </li>
  );
}
