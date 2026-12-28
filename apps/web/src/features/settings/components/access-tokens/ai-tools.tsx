import {Plug} from 'lucide-react';
import type {ComponentType, SVGProps} from 'react';

import Claude from '@/assets/icons/ai-tools/claude';
import Cursor from '@/assets/icons/ai-tools/cursor';
import GitHubCopilot from '@/assets/icons/ai-tools/github-copilot';
import OpenAI from '@/assets/icons/ai-tools/openai';
import {CodeBlock} from '@/components/core/code-block';
import type {NumberedStep} from '@/components/core/numbered-steps';

import type {SettingsSearch} from '../../utils/settings-search';
import {InstallLink, StepBody} from './tool-step';

const SAVE_TOKEN = 'export WISP_TOKEN="<your token>"';
// Windows: a user environment variable reaches apps started afterwards, and no synced folder holds it.
const SAVE_TOKEN_WINDOWS =
  "[Environment]::SetEnvironmentVariable('WISP_TOKEN', (Read-Host 'Wisp token'), 'User')";

const saveTokenStep = (tool: string): NumberedStep => ({
  id: 'keep-token',
  title: `Keep your token where ${tool} can read it`,
  body: (
    <StepBody>
      <p>
        Add this line to a shell profile only you can read, such as ~/.zshrc. Then open a new
        terminal, and restart {tool} if it is open.
      </p>
      <CodeBlock label='Shell profile' code={SAVE_TOKEN} />
      <p>On Windows, run this in PowerShell instead and paste the token when asked.</p>
      <CodeBlock label='PowerShell' code={SAVE_TOKEN_WINDOWS} />
    </StepBody>
  ),
});

const cursorServer = (url: string) => ({url, headers: {Authorization: 'Bearer ${env:WISP_TOKEN}'}});

// Cursor: an install link opens Cursor with the server ready to add (cursor.com/docs/mcp/install-links).
const cursorInstallLink = (url: string) =>
  `cursor://anysphere.cursor-deeplink/mcp/install?name=wisp&config=${encodeURIComponent(btoa(JSON.stringify(cursorServer(url))))}`;

// VS Code: asks for an input once, hidden, and keeps it in its secret storage.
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

const vsCodeInstallLink = (url: string) =>
  `vscode:mcp/install?${encodeURIComponent(JSON.stringify({name: 'wisp', ...vsCodeServer(url), inputs: [VS_CODE_TOKEN_INPUT]}))}`;

type StepsContext = {url: string; createToken: NumberedStep};

const claudeAppSteps = ({url, createToken}: StepsContext): NumberedStep[] => [
  createToken,
  {
    id: 'add',
    title: 'Add Wisp to Claude',
    body: (
      <StepBody>
        <p>
          In Claude, open Plugins. Choose Add, then Add custom connector. Enter this URL and choose
          Continue.
        </p>
        <CodeBlock label='Server URL' code={url} />
        <p>Wisp also works in the Claude desktop app.</p>
      </StepBody>
    ),
  },
  {
    id: 'log-in',
    title: 'Log in with your token',
    body: (
      <StepBody>
        <p>
          Choose API key and paste your token. Keep Send as on Authorization: Bearer, then choose
          Add.
        </p>
      </StepBody>
    ),
  },
];

const claudeCodeSteps = ({url, createToken}: StepsContext): NumberedStep[] => [
  createToken,
  saveTokenStep('Claude Code'),
  {
    id: 'add',
    title: 'Add Wisp to Claude Code',
    body: (
      <StepBody>
        <p>
          Run this once in a terminal, then start Claude Code from a new terminal so it can read the
          token.
        </p>
        <CodeBlock
          label='Command'
          // Claude Code: expands `${VAR}` in a header itself when it connects.
          code={`claude mcp add --transport http --scope user wisp ${url} --header 'Authorization: Bearer \${WISP_TOKEN}'`}
        />
      </StepBody>
    ),
  },
];

const codexSteps = ({url, createToken}: StepsContext): NumberedStep[] => [
  createToken,
  saveTokenStep('Codex'),
  {
    id: 'add',
    title: 'Add Wisp to ~/.codex/config.toml',
    body: (
      <StepBody>
        <p>The Codex app, CLI and IDE extension all read this file.</p>
        <CodeBlock
          label='config.toml'
          code={`[mcp_servers.wisp]\nurl = "${url}"\nbearer_token_env_var = "WISP_TOKEN"`}
        />
      </StepBody>
    ),
  },
];

const copilotSteps = ({url, createToken}: StepsContext): NumberedStep[] => [
  createToken,
  {
    id: 'add',
    title: 'Add Wisp to Copilot in VS Code',
    body: (
      <StepBody>
        <InstallLink href={vsCodeInstallLink(url)} label='Install in VS Code' />
        <p>When VS Code asks for your Wisp access token, paste it.</p>
        <p>Or run MCP: Open User Configuration and add this yourself.</p>
        <CodeBlock
          label='mcp.json'
          code={JSON.stringify(
            {inputs: [VS_CODE_TOKEN_INPUT], servers: {wisp: vsCodeServer(url)}},
            null,
            2,
          )}
        />
      </StepBody>
    ),
  },
];

const cursorSteps = ({url, createToken}: StepsContext): NumberedStep[] => [
  createToken,
  saveTokenStep('Cursor'),
  {
    id: 'add',
    title: 'Add Wisp to Cursor',
    body: (
      <StepBody>
        <InstallLink href={cursorInstallLink(url)} label='Install in Cursor' />
        <p>
          Or add it to ~/.cursor/mcp.json yourself. If the file already lists MCP servers, add the
          wisp entry to them.
        </p>
        <CodeBlock
          label='mcp.json'
          code={JSON.stringify({mcpServers: {wisp: cursorServer(url)}}, null, 2)}
        />
      </StepBody>
    ),
  },
];

const otherSteps = ({url, createToken}: StepsContext): NumberedStep[] => [
  createToken,
  {
    id: 'add',
    title: 'Add Wisp as an MCP server',
    body: (
      <StepBody>
        <p>Choose the Streamable HTTP transport.</p>
        <CodeBlock label='Server URL' code={url} />
      </StepBody>
    ),
  },
  {
    id: 'log-in',
    title: 'Log in with your token',
    body: (
      <StepBody>
        <p>Choose Bearer token and paste your token, or send it in this header.</p>
        <CodeBlock label='Header' code='Authorization: Bearer <your token>' />
      </StepBody>
    ),
  },
];

type AiTool = {
  value: string;
  label: string;
  Icon: ComponentType<SVGProps<SVGSVGElement>>;
  tokenDays?: SettingsSearch['days'];
  steps: (context: StepsContext) => NumberedStep[];
};

export const AI_TOOLS: [AiTool, ...AiTool[]] = [
  // Claude: keeps a connector's token until the connector is added again.
  {
    value: 'claude-app',
    label: 'Claude app',
    Icon: Claude,
    tokenDays: 365,
    steps: claudeAppSteps,
  },
  {value: 'claude-code', label: 'Claude Code', Icon: Claude, steps: claudeCodeSteps},
  {value: 'codex', label: 'Codex', Icon: OpenAI, steps: codexSteps},
  {value: 'copilot', label: 'GitHub Copilot', Icon: GitHubCopilot, steps: copilotSteps},
  {value: 'cursor', label: 'Cursor', Icon: Cursor, steps: cursorSteps},
  {value: 'other', label: 'Other', Icon: Plug, steps: otherSteps},
];
