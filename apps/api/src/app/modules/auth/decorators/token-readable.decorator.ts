import {SetMetadata} from '@nestjs/common';

export const TOKEN_READABLE_KEY = 'tokenReadable';
export const TokenReadable = () => SetMetadata(TOKEN_READABLE_KEY, true);
