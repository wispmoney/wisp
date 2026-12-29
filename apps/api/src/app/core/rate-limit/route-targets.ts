import type {ExecutionContext} from '@nestjs/common';

export const routeTargets = (context: ExecutionContext) => [context.getHandler(), context.getClass()];
