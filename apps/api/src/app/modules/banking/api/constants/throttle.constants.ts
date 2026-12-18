import {minutes} from '@nestjs/throttler';

export const BROWSING_THROTTLE = {default: {limit: 300, ttl: minutes(1)}};
