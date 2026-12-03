import {Injectable} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {Repository} from 'typeorm';

import {OperatorSettings} from './operator-settings.entity';

@Injectable()
export class OperatorSettingsService {
	constructor(
		@InjectRepository(OperatorSettings)
		private readonly repository: Repository<OperatorSettings>,
	) {}

	get(): Promise<OperatorSettings> {
		return this.repository.findOneByOrFail({id: 1});
	}
}
