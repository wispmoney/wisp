import {expect, test} from 'vitest';

import {OFFLINE, failureOf} from '../../src/hooks/use-held-failure';

const SERVER = new Error('Server error');
const NEWER = new Error('Newer server error');

const FAILED = {isError: true, error: SERVER, fetchStatus: 'idle'} as const;
const FAILED_AGAIN = {isError: true, error: NEWER, fetchStatus: 'idle'} as const;
const LOADING = {isError: false, error: null, fetchStatus: 'fetching'} as const;
const WAITING = {isError: false, error: null, fetchStatus: 'paused'} as const;
const AT_REST = {isError: false, error: null, fetchStatus: 'idle'} as const;

const left = (error: unknown) => ({error, isPressed: false});
const pressed = (error: unknown) => ({error, isPressed: true});

test.each([
  {when: 'a first read loads', read: LOADING, held: null, shows: null},
  {when: 'a read fails', read: FAILED, held: null, shows: left(SERVER)},
  {
    when: 'a failed read loads again by itself',
    read: LOADING,
    held: left(SERVER),
    shows: left(SERVER),
  },
  {
    when: 'a failed read loads after a press',
    read: LOADING,
    held: pressed(SERVER),
    shows: pressed(SERVER),
  },
  {
    when: 'a pressed read fails again',
    read: FAILED_AGAIN,
    held: pressed(SERVER),
    shows: left(NEWER),
  },
  {when: 'a first read waits offline', read: WAITING, held: null, shows: left(OFFLINE)},
  {
    when: 'a failed read waits offline by itself',
    read: WAITING,
    held: left(SERVER),
    shows: left(OFFLINE),
  },
  {
    when: 'a failed read waits offline after a press',
    read: WAITING,
    held: pressed(SERVER),
    shows: pressed(OFFLINE),
  },
  {
    when: 'the connection returns without a press',
    read: LOADING,
    held: left(OFFLINE),
    shows: null,
  },
  {
    when: 'the connection returns after a press',
    read: LOADING,
    held: pressed(OFFLINE),
    shows: pressed(OFFLINE),
  },
  {when: 'a pressed read comes to rest', read: AT_REST, held: pressed(OFFLINE), shows: null},
])('$when', ({read, held, shows}) => {
  expect(failureOf(read, held)).toEqual(shows);
});
