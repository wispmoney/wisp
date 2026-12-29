import {Module} from '@nestjs/common';
import {TypeOrmModule} from '@nestjs/typeorm';

import {ClosedTaskController} from './api/closed-task.controller';
import {StoredClosedTask} from './closed-task.entity';
import {ClosedTaskService} from './closed-task.service';

@Module({
	imports: [TypeOrmModule.forFeature([StoredClosedTask])],
	providers: [ClosedTaskService],
	controllers: [ClosedTaskController],
})
export class ClosedTasksModule {}
