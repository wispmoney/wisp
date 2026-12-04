import {ChevronRight, Plug} from 'lucide-react';
import {ComponentType, ReactNode, SVGProps, useState} from 'react';

import Claude from '@/assets/icons/ai-tools/claude';
import Cursor from '@/assets/icons/ai-tools/cursor';
import GitHubCopilot from '@/assets/icons/ai-tools/github-copilot';
import OpenAI from '@/assets/icons/ai-tools/openai';
import {Button} from '@/components/ui/button';
import {ToggleGroup, ToggleGroupItem} from '@/components/ui/toggle-group';

import {usePersonalAccessTokens} from '../../api/use-personal-access-tokens';
import {TokenLifetime} from '../../types/create-personal-access-token.dto';
import {CodeBlock} from './code-block';

type Tool = 'claude-app' | 'claude-code' | 'copilot' | 'codex' | 'cursor' | 'other';

type ToolChoice = {
  value: Tool;
  label: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
};

const CLAUDE_APP: ToolChoice = {value: 'claude-app', label: 'Claude app', icon: Claude};

/** Claude keeps a token until its connector is added again, so a year spares most reconnecting. */
const CLAUDE_APP_LIFETIME: TokenLifetime = 365;

/**
 * The most used developer tools that take a Wisp token, the agent apps before the editor tools, each by its maker's
 * monochrome mark (Simple Icons, CC0); Other tool takes a plain glyph.
 */
const DEVELOPER_TOOLS: ToolChoice[] = [
  {value: 'claude-code', label: 'Claude Code', icon: Claude},
  {value: 'codex', label: 'Codex', icon: OpenAI},
  {value: 'copilot', label: 'GitHub Copilot', icon: GitHubCopilot},
  {value: 'cursor', label: 'Cursor', icon: Cursor},
  {value: 'other', label: 'Other tool', icon: Plug},
];

const SAVE_TOKEN = 'export WISP_TOKEN="<your token>"';
// Asks for the token, so it stays out of the command history, and keeps it in the account's own environment, which
// apps started afterwards read and no synced folder holds.
const SAVE_TOKEN_WINDOWS =
  "[Environment]::SetEnvironmentVariable('WISP_TOKEN', (Read-Host 'Wisp token'), 'User')";

/**
 * The one place the token lives: a line in the private shell profile, read by Claude Code, Codex and Cursor alike, so no
 * command argument or tool configuration holds it.
 */
const saveTokenStep = (tool: string) => ({
  title: `Keep your token where ${tool} can read it`,
  body: (
    <>
      <p className='mb-3'>
        Add this line to a shell profile only you can read, such as ~/.zshrc. Then open a new
        terminal, and restart {tool} if it is open.
      </p>
      <CodeBlock label='Shell profile' code={SAVE_TOKEN} />
      <p className='mt-3 mb-3'>
        On Windows, run this in PowerShell instead and paste the token when asked.
      </p>
      <CodeBlock label='PowerShell' code={SAVE_TOKEN_WINDOWS} />
    </>
  ),
});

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

function toolSteps(tool: Tool, url: string): {title: string; body: ReactNode}[] {
  switch (tool) {
    case 'claude-app':
      return [
        {
          title: 'Add Wisp to Claude',
          body: (
            <>
              <p className='mb-3'>
                In Claude, open Plugins. Choose Add, then Add custom connector. Enter this URL and
                choose Continue.
              </p>
              <CodeBlock label='Server URL' code={url} />
              <p className='mt-3'>The connector also works in the Claude desktop app.</p>
            </>
          ),
        },
        {
          title: 'Log in with your token',
          body: (
            <>
              <p>
                Choose API key and paste your token. Keep Send as on Authorization: Bearer, then
                choose Add.
              </p>
              <p className='mt-3'>
                {
                  "Claude can't change a saved token. To use a new one, remove Wisp from Claude and add it again."
                }
              </p>
              <p className='mt-3'>{"Claude's Free plan allows one custom connector."}</p>
            </>
          ),
        },
      ];
    case 'claude-code':
      return [
        saveTokenStep('Claude Code'),
        {
          title: 'Add Wisp to Claude Code',
          body: (
            <>
              <p className='mb-3'>
                Run this once in a terminal, then start Claude Code from a new terminal so it can
                read the token.
              </p>
              <CodeBlock
                label='Command'
                // One line, so it runs as it is in PowerShell too; the quotes keep the variable for Claude Code to read.
                code={`claude mcp add --transport http --scope user wisp ${url} --header 'Authorization: Bearer \${WISP_TOKEN}'`}
              />
            </>
          ),
        },
      ];
    case 'codex':
      return [
        saveTokenStep('Codex'),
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
        saveTokenStep('Cursor'),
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
          title: 'Log in with your token',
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
  onCreate: (event: React.MouseEvent<HTMLElement>, expiresInDays?: TokenLifetime) => void;
}) {
  const [tool, setTool] = useState<Tool>('claude-app');
  const forClaudeApp = tool === 'claude-app';
  // With no tokens, the empty state above holds the only Create token.
  const {data: tokens} = usePersonalAccessTokens();
  const serverUrl = new URL(
    `${import.meta.env.VITE_API_URL.replace(/\/+$/, '')}/mcp`,
    window.location.origin,
  ).href;
  const steps = [
    {
      title: 'Create an access token',
      body:
        // The Claude app's own button keeps its longer lifetime, which the empty state's button doesn't offer.
        tokens?.length === 0 && !forClaudeApp ? (
          <p>Use Create token above.</p>
        ) : (
          <Button
            variant='outline'
            size='sm'
            onClick={(event) => onCreate(event, forClaudeApp ? CLAUDE_APP_LIFETIME : undefined)}
            className='mt-2 max-sm:h-11'
          >
            Create token
          </Button>
        ),
    },
    ...toolSteps(tool, serverUrl),
  ];

  return (
    // Closed until asked for: the steps are needed once per tool, the tokens above every visit.
    <details
      className='group overflow-hidden rounded-lg border bg-card'
      data-testid='mcp-connection'
    >
      <summary className='flex min-h-16 cursor-pointer touch-manipulation list-none items-center gap-3 px-4 py-3 text-body font-medium transition-colors hover:wash-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden'>
        <ChevronRight
          aria-hidden='true'
          className='size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90'
        />
        How to connect an AI tool
      </summary>
      <div className='space-y-3 border-t p-4'>
        <p className='text-body-small text-muted-foreground'>
          Choose your tool; any that accepts an access token works.
        </p>
        <ToggleGroup
          type='single'
          value={tool}
          onValueChange={(next) => next && setTool(next as Tool)}
          aria-label='Your AI tool'
          className='grid grid-cols-3 items-stretch gap-2 md:grid-cols-5'
        >
          <ToolItem item={CLAUDE_APP} />
          <h3 className='col-span-full pt-2 text-label text-muted-foreground'>For developers</h3>
          {DEVELOPER_TOOLS.map((item) => (
            <ToolItem key={item.value} item={item} />
          ))}
        </ToggleGroup>
      </div>
      <ol aria-label='Connection steps' className='divide-y border-t'>
        {steps.map((step, index) => (
          <Step key={`${tool}-${index}`} number={index + 1} title={step.title}>
            {step.body}
          </Step>
        ))}
      </ol>
    </details>
  );
}

function ToolItem({item}: {item: ToolChoice}) {
  return (
    <ToggleGroupItem
      value={item.value}
      className='h-auto min-h-18 touch-manipulation flex-col gap-1.5 border bg-background px-1.5 py-3 text-center text-body-small leading-tight hover:bg-accent hover:text-foreground active:bg-accent data-[state=on]:border-primary data-[state=on]:wash-selection data-[state=on]:text-foreground data-[state=on]:ring-1 data-[state=on]:ring-primary data-[state=on]:ring-inset data-[state=on]:hover:wash-selection-hover [&_svg]:size-6'
    >
      <item.icon aria-hidden='true' />
      {item.label}
    </ToggleGroupItem>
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
