import {useState} from 'react';

import {Button} from '@/components/core/button';
import {Fold} from '@/components/core/fold';
import {type NumberedStep, NumberedSteps} from '@/components/core/numbered-steps';
import {SelectField} from '@/components/core/select-field';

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

export function ConnectAiTool() {
  const [chosen, setChosen] = useState(AI_TOOLS[0].value);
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
    <section aria-label={TITLE}>
      <Fold title={TITLE}>
        <div className='flex flex-col gap-5 pt-1'>
          <p className='text-copy text-balance text-ink-quiet'>
            Any tool that accepts an access token works.
          </p>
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
      </Fold>
    </section>
  );
}
