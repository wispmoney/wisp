import {expect} from '@jest/globals';

export const UNDOABLE = {
	undoId: expect.any(String),
	undoableUntil: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/),
};
