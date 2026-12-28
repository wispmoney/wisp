import {useId, useState} from 'react';

import {Button} from '@/components/core/button';
import {WordBone} from '@/components/core/line-bone';
import {type NumberedStep, NumberedSteps} from '@/components/core/numbered-steps';
import {PropertyGroup} from '@/components/core/property-row';
import {SelectField} from '@/components/core/select-field';
import {WidestLabel} from '@/components/core/widest-label';

import {AI_TOOLS} from './ai-tools';
import {useOpenCreateToken} from './use-open-create-token';

const serverUrl = () =>
  new URL(`${import.meta.env.VITE_API_URL.replace(/\/+$/, '')}/mcp`, window.location.origin).href;

const OPTIONS = AI_TOOLS.map(({value, label, Icon}) => ({
  value,
  label,
  icon: <Icon aria-hidden />,
}));

const TITLE = 'Connect an AI tool';
const DETAIL = 'Any tool that accepts an access token works.';

export const ConnectAiToolBones = () => (
  <PropertyGroup title={<WordBone words={TITLE} />}>
    <p className='text-copy text-balance'>
      <WordBone words={DETAIL} />
    </p>
  </PropertyGroup>
);

export function ConnectAiTool() {
  const [chosen, setChosen] = useState(AI_TOOLS[0].value);
  const [open, setOpen] = useState(false);
  const stepsId = useId();
  const openCreate = useOpenCreateToken();
  const {tokenDays, steps} = AI_TOOLS.find(({value}) => value === chosen) ?? AI_TOOLS[0];
  const createToken: NumberedStep = {
    id: 'create-token',
    title: 'Create an access token',
    body: (
      <Button variant='text' onClick={(event) => openCreate(event, tokenDays)}>
        Create token
      </Button>
    ),
  };

  return (
    <PropertyGroup
      title={TITLE}
      action={
        <Button
          variant='text'
          aria-expanded={open}
          aria-controls={stepsId}
          onClick={() => setOpen(!open)}
        >
          <WidestLabel labels={['Show steps', 'Hide steps']} className='justify-items-end'>
            {open ? 'Hide steps' : 'Show steps'}
          </WidestLabel>
        </Button>
      }
    >
      <p className='text-copy text-balance text-ink-quiet'>{DETAIL}</p>
      <div id={stepsId} hidden={!open}>
        <div className='flex flex-col gap-5 pt-4'>
          <SelectField
            label='Your AI tool'
            value={chosen}
            options={OPTIONS}
            onValueChange={setChosen}
          />
          <NumberedSteps
            key={chosen}
            label='Connection steps'
            steps={steps({url: serverUrl(), createToken})}
          />
        </div>
      </div>
    </PropertyGroup>
  );
}
