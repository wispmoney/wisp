import {Body, Controller, Get, Put} from '@nestjs/common';
import {type ClosedTask, type ClosedTaskList, type ClosedTaskRequest, closedTaskSchema} from '@wisp/contracts';

import {ZodValidationPipe} from '@core/validation/zod-validation.pipe';
import {Account} from '@modules/account/account.entity';
import {CurrentAccount} from '@modules/auth/decorators/current-user.decorator';

import {ClosedTaskService} from '../closed-task.service';

@Controller('closed-tasks')
export class ClosedTaskController {
	constructor(private readonly closedTaskService: ClosedTaskService) {}

	@Get()
	async list(@CurrentAccount() account: Account): Promise<ClosedTaskList> {
		return {tasks: await this.closedTaskService.list(account.id)};
	}

	@Put()
	close(
		@CurrentAccount() account: Account,
		@Body(new ZodValidationPipe(closedTaskSchema)) task: ClosedTaskRequest,
	): Promise<ClosedTask> {
		return this.closedTaskService.close(account.id, task);
	}
}
