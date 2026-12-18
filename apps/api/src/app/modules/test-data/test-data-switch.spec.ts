import {ENV_VALUES, NodeEnv} from '@core/config/config.schema';

import {registersTestData} from './test-data-switch';

const REGISTERS: Record<NodeEnv, boolean> = {development: false, production: false, test: true};

describe('registersTestData', () => {
	it.each(ENV_VALUES.map((env) => [env, REGISTERS[env]] as const))(
		'with NODE_ENV=%s registers the test-data routes: %s',
		(env, registers) => {
			expect(registersTestData({NODE_ENV: env})).toBe(registers);
		},
	);

	it('does not register them without NODE_ENV', () => {
		expect(registersTestData({})).toBe(false);
	});
});
