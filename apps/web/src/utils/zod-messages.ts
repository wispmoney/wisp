import {z} from 'zod';

const MISSING_VALUE_MESSAGE = 'Required';

z.config({
  customError: (issue) =>
    issue.code === 'invalid_type' && issue.input === undefined ? MISSING_VALUE_MESSAGE : undefined,
});
