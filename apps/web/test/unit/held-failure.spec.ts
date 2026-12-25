import {expect, test} from 'vitest';

import {DEVICE_OFFLINE, WISP_UNREACHABLE, failureOf} from '../../src/hooks/use-held-failure';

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
  {
    when: 'a first read waits offline',
    read: WAITING,
    online: false,
    held: null,
    shows: left(DEVICE_OFFLINE),
  },
  {
    when: 'a failed read waits offline by itself',
    read: WAITING,
    online: false,
    held: left(SERVER),
    shows: left(DEVICE_OFFLINE),
  },
  {
    when: 'a failed read waits offline after a press',
    read: WAITING,
    online: false,
    held: pressed(SERVER),
    shows: pressed(DEVICE_OFFLINE),
  },
  {
    when: 'the connection returns without a press',
    read: LOADING,
    held: left(DEVICE_OFFLINE),
    shows: null,
  },
  {
    when: 'the connection returns after a press',
    read: LOADING,
    held: pressed(DEVICE_OFFLINE),
    shows: pressed(DEVICE_OFFLINE),
  },
  {
    when: 'a first read waits because Wisp is unreachable',
    read: WAITING,
    held: null,
    shows: left(WISP_UNREACHABLE),
  },
  {
    when: 'the device goes offline while Wisp is unreachable',
    read: WAITING,
    online: false,
    held: pressed(WISP_UNREACHABLE),
    shows: pressed(DEVICE_OFFLINE),
  },
  {
    when: 'the device is back while a pressed read still waits',
    read: WAITING,
    held: pressed(DEVICE_OFFLINE),
    shows: pressed(DEVICE_OFFLINE),
  },
  {
    when: 'Wisp answers again without a press',
    read: LOADING,
    held: left(WISP_UNREACHABLE),
    shows: null,
  },
  {when: 'a pressed read comes to rest', read: AT_REST, held: pressed(DEVICE_OFFLINE), shows: null},
])('$when', ({read, held, shows, online = true}) => {
  const failure = failureOf(read, held, online);
  expect(failure?.error).toBe(shows?.error);
  expect(failure?.isPressed).toBe(shows?.isPressed);
});
