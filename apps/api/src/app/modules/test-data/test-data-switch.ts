import {ConditionalModule} from '@nestjs/config';

import {TestDataModule} from './test-data.module';

export function registersTestData(env: NodeJS.ProcessEnv): boolean {
	return env.NODE_ENV === 'test';
}

export const testDataModuleWhenTesting = () => ConditionalModule.registerWhen(TestDataModule, registersTestData);
