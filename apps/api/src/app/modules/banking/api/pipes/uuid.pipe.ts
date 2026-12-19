import {ParseUUIDPipe} from '@nestjs/common';

export const UUID_PIPE = new ParseUUIDPipe({version: '4'});
