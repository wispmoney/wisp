import {createHmac} from 'node:crypto';

export const keyedHash = (secret: string, value: string) => createHmac('sha256', secret).update(value).digest('hex');
