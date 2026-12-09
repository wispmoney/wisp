import type {BankAccountJoinPair, BankAccountJoinRequest} from '@wisp/contracts';
import {Type} from 'class-transformer';
import {ArrayMaxSize, IsArray, IsUUID, ValidateNested} from 'class-validator';

/** More pairs than any owner's accounts make; joins run one transaction each. */
const MAX_PAIRS = 100;

class BankAccountJoinPairDto implements BankAccountJoinPair {
	@IsUUID('4')
	importedAccountId: string;

	@IsUUID('4')
	syncedAccountId: string;
}

export class BankAccountJoinDto implements BankAccountJoinRequest {
	@IsArray()
	@ArrayMaxSize(MAX_PAIRS)
	@ValidateNested({each: true})
	@Type(() => BankAccountJoinPairDto)
	join: BankAccountJoinPairDto[];

	@IsArray()
	@ArrayMaxSize(MAX_PAIRS)
	@ValidateNested({each: true})
	@Type(() => BankAccountJoinPairDto)
	keepApart: BankAccountJoinPairDto[];
}
