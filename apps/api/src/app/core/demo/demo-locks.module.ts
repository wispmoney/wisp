import {Module} from '@nestjs/common';

import {DemoLocks} from './demo-locks';

@Module({
	providers: [DemoLocks],
	exports: [DemoLocks],
})
export class DemoLocksModule {}
