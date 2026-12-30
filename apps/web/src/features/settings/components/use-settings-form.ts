import {type MutationKey, matchMutation, useQueryClient} from '@tanstack/react-query';
import {type RouterHistory, useNavigate, useRouter, useSearch} from '@tanstack/react-router';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {openerFinder} from '@/hooks/use-return-focus';

import type {SettingsSectionKey} from '../sections';
import {type OpenedForm, openedForm} from '../utils/settings-search';

type Opening = {id: number; firstId: number; form: OpenedForm; isOver: boolean};

type SettingsForm = {
  close: () => void;
  hold: (held: boolean) => void;
  isLive: () => boolean;
  offerBack: (goBack: (() => void) | undefined) => void;
  showOnce: (shown: boolean) => void;
};

type OpenForm = (form: OpenedForm, opener?: HTMLElement) => void;

export const OpenFormContext = createContext<OpenForm | null>(null);
type SettingsFormFoot = {foot: HTMLElement | null; formId: string};

export const SettingsFormContext = createContext<SettingsForm | null>(null);
export const SettingsFormFootContext = createContext<SettingsFormFoot | null>(null);

export function useOpenSettingsForm() {
  const open = useContext(OpenFormContext);
  if (!open) throw new Error('useOpenSettingsForm must be used inside Settings');
  return open;
}

export function useSettingsForm() {
  const form = useContext(SettingsFormContext);
  if (!form) throw new Error('useSettingsForm must be used inside a form of Settings');
  return form;
}

export function useSettingsFormFoot() {
  const foot = useContext(SettingsFormFootContext);
  if (!foot) throw new Error('useSettingsFormFoot must be used inside a form of Settings');
  return foot;
}

export function useClosesOnceDone(mutationKey: MutationKey) {
  const {close} = useSettingsForm();
  const requests = useQueryClient().getMutationCache();
  useEffect(
    () =>
      requests.subscribe((event) => {
        if (event.type !== 'updated' || event.action.type !== 'success') return;
        if (matchMutation({mutationKey}, event.mutation)) close();
      }),
    [close, mutationKey, requests],
  );
}

export function useStepBack(goBack: (() => void) | undefined) {
  const {offerBack} = useSettingsForm();
  const latest = useRef(goBack);
  useLayoutEffect(() => {
    latest.current = goBack;
  });
  const hasStepBefore = goBack !== undefined;
  useLayoutEffect(() => {
    if (!hasStepBefore) return;
    offerBack(() => latest.current?.());
    return () => offerBack(undefined);
  }, [hasStepBefore, offerBack]);
}

export function useShowsOnce(shown: boolean) {
  const {showOnce} = useSettingsForm();
  useLayoutEffect(() => {
    if (!shown) return;
    showOnce(true);
    return () => showOnce(false);
  }, [shown, showOnce]);
}

function onReturnToForm(history: RouterHistory, returned: () => void) {
  let entry = history.location.state.__TSR_key;
  return history.subscribe(({location, action}) => {
    const isAnotherEntry = location.state.__TSR_key !== entry;
    entry = location.state.__TSR_key;
    const isTraversal = action.type !== 'PUSH' && action.type !== 'REPLACE';
    if (isAnotherEntry && isTraversal && new URLSearchParams(location.search).has('form'))
      returned();
  });
}

const over = (opening: Opening | undefined) =>
  opening && !opening.isOver ? {...opening, isOver: true} : opening;

function useOpening(asked: OpenedForm | undefined) {
  const {history} = useRouter();
  const [opening, setOpening] = useState<Opening>();
  const isSame = opening && asked && !opening.isOver && opening.form.form === asked.form;
  if (asked && !isSame) {
    const id = (opening?.id ?? 0) + 1;
    const firstId = opening && !opening.isOver ? opening.firstId : id;
    setOpening({id, firstId, form: asked, isOver: false});
  }
  if (!asked && opening && !opening.isOver) setOpening(over);
  useEffect(() => onReturnToForm(history, () => setOpening(over)), [history]);
  return opening;
}

export function useSettingsForms(section: SettingsSectionKey | undefined) {
  const router = useRouter();
  const navigate = useNavigate();
  const asked = openedForm(useSearch({from: '/settings'}), section);
  const opening = useOpening(asked);
  const id = opening?.id;
  const liveId = opening?.isOver ? undefined : id;
  const live = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    live.current = liveId;
  }, [liveId]);

  const [heldId, setHeldId] = useState<number>();
  const heldNow = useRef<number | undefined>(undefined);
  const isHeld = useCallback(
    () => heldNow.current !== undefined && heldNow.current === live.current,
    [],
  );
  const [step, setStep] = useState<{id: number | undefined; goBack: () => void}>();
  const [onceId, setOnceId] = useState<number>();
  const opener = useRef<() => HTMLElement | undefined>(undefined);

  const open = useCallback<OpenForm>(
    (form, from) => {
      const replace = openedForm(router.latestLocation.search, section) !== undefined;
      if (!replace) opener.current = from && openerFinder(from);
      void navigate({
        to: '.',
        search: form,
        state: ({settings, ...previous}) => ({
          ...previous,
          settings: settings && {...settings, afterSection: replace ? settings.afterSection : true},
        }),
        replace,
        resetScroll: false,
      });
    },
    [navigate, router, section],
  );

  const form = useMemo<SettingsForm>(() => {
    const isLive = () => live.current === id;
    return {
      isLive,
      close: () => {
        if (!isLive()) return;
        live.current = undefined;
        const {search, state} = router.latestLocation;
        if (search.form === undefined) return;
        if (state.settings?.afterSection) return router.history.back();
        void navigate({to: '.', search: {}, state: true, replace: true, resetScroll: false});
      },
      hold: (value) => {
        if (!isLive()) return;
        heldNow.current = value ? id : undefined;
        setHeldId(heldNow.current);
      },
      offerBack: (goBack) => setStep(goBack && {id, goBack: () => void (isLive() && goBack())}),
      showOnce: (shown) => setOnceId(shown ? id : undefined),
    };
  }, [id, navigate, router]);

  return {
    open,
    opening,
    form,
    opener,
    goBack: step?.id === id ? step?.goBack : undefined,
    held: heldId !== undefined && heldId === liveId,
    showsOnce: onceId !== undefined && onceId === liveId,
    isHeld,
  };
}
