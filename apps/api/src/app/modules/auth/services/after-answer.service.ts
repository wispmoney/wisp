import {Injectable, Logger, OnModuleDestroy} from '@nestjs/common';

@Injectable()
export class AfterAnswerService implements OnModuleDestroy {
	private readonly logger = new Logger(AfterAnswerService.name);
	private readonly running = new Set<Promise<void>>();

	run(name: string, work: () => Promise<void>): void {
		const done = new Promise<void>((resolve) => setImmediate(resolve))
			.then(work)
			.catch((error: unknown) => this.logger.error(`Failed after the answer: ${name}.`, error))
			.finally(() => this.running.delete(done));
		this.running.add(done);
	}

	async settled(): Promise<void> {
		while (this.running.size > 0) await Promise.all(this.running);
	}

	async onModuleDestroy(): Promise<void> {
		await this.settled();
	}
}
