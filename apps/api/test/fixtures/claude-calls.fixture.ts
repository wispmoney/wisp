import type {AiUsageRecorder} from '@core/anthropic/ai-usage-recorder.service';
import {ClaudeCalls} from '@core/anthropic/claude-calls.service';
import type {ConfigurationService} from '@core/config/config.service';

import {everyAccountIsReal} from './demo-locks.fixture';

export function claudeCalls(config: ConfigurationService, client?: {create: jest.Mock}): ClaudeCalls {
	const usage = {record: jest.fn()} as unknown as AiUsageRecorder;
	return new ClaudeCalls(config, usage, everyAccountIsReal(), client && ({messages: client} as never));
}
