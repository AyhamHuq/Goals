import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Family } from '../../practice/family';
import type { PracticeControls } from '../../practice/PracticeContext';
import { closeTopModal, PRACTICE_BAR_HEIGHT, topModal, usePracticeStage } from '../../practice/stage';
import type { PracticeStore } from '../../practice/store';
import { clip, EDGE, GAP, placeCard, whole } from './place';
import type { Box } from './place';
import { act, findTarget, isOurClick } from './targets';
import type { Chapter, Done, TourStep } from './types';

/*
 * Runs a chapter over the app. Each step lands first: on its page, with the sheets it does not need
 * closed, its target found and scrolled into view. From then on a frame loop keeps the light on the
 * target and notices when a step is finished, or when the member went somewhere it cannot be.
 */

/** How long a sheet that is closing by itself gets before the tour closes it, in ms */
const SHEET_GRACE = 400;
const SHEET_TRIES = 4;
/** A frame counts for no more than this: on a slow phone a form that is saving can take longer than the grace */
const LONG_FRAME = 50;
/** After this a target counts as not there: the step goes on without a light */
const GIVE_UP = 2500;
/** How long something may be gone (while the app refreshes, say) before the step starts over */
const GONE = 300;
const TARGET_GONE = 1200;
/** Use of a control ends the step when it has been left alone this long */
const USED = 700;
/** Text fields: a tap only puts the cursor in one, and on a phone brings up the keyboard */
const TYPED_IN = 'textarea, input:not([type="range"], [type="checkbox"], [type="radio"])';

/** A phone's keyboard comes up, or goes away, within this */
const KEYBOARD_MOVES = 1000;

/** What the layout tells the page, for the styles in PracticeStage */
const VARS = ['--tour-room', '--tour-form-top'];

/** looking: still landing. none: points at nothing. lost: what it points at is not on the screen */
export type Light = 'looking' | 'lit' | 'none' | 'lost';

export interface Layout {
  lit: Box | null;
  /** Corners of what is lit, as CSS */
  radius: string;
  ring: Box | null;
  ringRadius: string;
  card: { left: number; top: number };
  /** Over a sheet, where there is little room */
  compact: boolean;
}

interface At {
  index: number;
  /** Counts landings, so that landing on the same step again is a new one */
  visit: number;
  grace: number;
}

const boxOf = (el: Element): Box => {
  const { left, top, right, bottom } = el.getBoundingClientRect();
  return { left, top, right, bottom };
};
const grow = (box: Box, by: number): Box => ({ left: box.left - by, top: box.top - by, right: box.right + by, bottom: box.bottom + by });

interface Look {
  /** Pinned to the screen, so that scrolling the page does not move it */
  fixed: boolean;
  radius: string;
  /** What it scrolls in, such as the middle of a dialog; null for the page itself */
  scroller: HTMLElement | null;
}

/**
 * Tells how an element is styled, reading it once for as long as the window keeps its width. The
 * frame loop asks on every frame, and reading styles all the way up the page costs the most of it.
 */
function makeLookOf(): (el: HTMLElement) => Look {
  let seen = new WeakMap<Element, Look>();
  let width = 0;
  return (el) => {
    if (window.innerWidth !== width) {
      width = window.innerWidth;
      seen = new WeakMap();
    }
    let look = seen.get(el);
    if (!look) {
      let fixed = false;
      let scroller: HTMLElement | null = null;
      for (let at: HTMLElement | null = el; at && at !== document.body && !fixed; at = at.parentElement) {
        const { position, overflowY } = getComputedStyle(at);
        fixed = position === 'fixed';
        if (!scroller && at !== el && /auto|scroll/.test(overflowY)) scroller = at;
      }
      look = { fixed, radius: getComputedStyle(el).borderRadius, scroller };
      seen.set(el, look);
    }
    return look;
  };
}

/** The part of the screen a card can be in: under the practice bar. */
function viewBox(host: HTMLElement): Box {
  const bar = host.querySelector('section')?.getBoundingClientRect().height || PRACTICE_BAR_HEIGHT;
  return { left: 0, top: bar, right: document.documentElement.clientWidth || window.innerWidth, bottom: window.innerHeight };
}

/**
 * Whether a phone's keyboard is up: much of the window's height is gone, and not by zooming in. Only
 * the height is used. While the keyboard is up iOS slides the page, and what it then says about where
 * things are cannot be relied on.
 */
function keyboardUp(): boolean {
  const seen = window.visualViewport;
  return !!seen && window.innerHeight - seen.height * seen.scale > 100;
}

/** The page above what is pinned to the bottom of the screen (tabs, Close out), unless that is the target. */
function pageBox(view: Box, target: HTMLElement | null): Box {
  const bars = [...document.querySelectorAll('[data-tour-bar]')].filter((bar) => !target || !bar.contains(target));
  const tops = bars.map((bar) => bar.getBoundingClientRect()).filter((r) => r.height > 0).map((r) => r.top);
  return { ...view, bottom: Math.min(view.bottom, ...tops) };
}

/** Tells one thing pointed at from another. Not by the element: a refresh can put a new one in its place. */
const nameOf = (el: HTMLElement) => `${el.dataset.tour} ${el.closest<HTMLElement>('[data-tour-id]')?.dataset.tourId}`;

const here = () => window.location.pathname + window.location.search;

/** Whether a step is finished by what is on the screen now; null for one finished by something happening. */
function holds(done: Done | undefined, family: Family): boolean | null {
  if (!done) return null;
  if ('shows' in done) return findTarget(done.shows, family) !== null;
  if ('hides' in done) return findTarget(done.hides, family) === null;
  if ('at' in done) return window.location.pathname === done.at || here() === done.at;
  return null;
}

type Practice = Pick<PracticeControls, 'leave'> & { store: PracticeStore; family: Family };

export function useTour(chapter: Chapter, { store, family, leave }: Practice) {
  const { host, setReach } = usePracticeStage();
  const navigate = useNavigate();
  // navigate is a new function on every page, and a step must not start over because of that
  const router = useRef({ navigate, leave });
  useLayoutEffect(() => {
    router.current = { navigate, leave };
  });
  const card = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<At>({ index: 0, visit: 0, grace: 0 });
  const [light, setLight] = useState<Light>('looking');
  const [layout, setLayout] = useState<Layout | null>(null);
  const [said, setSaid] = useState('');
  /** Steps the member has done, or that were done when they came to them */
  const [doneSteps, setDoneSteps] = useState<ReadonlySet<number>>(new Set());
  const [doing, setDoing] = useState(false);
  /** The member is typing on a phone: the light and the card are out of the way, and no step ends */
  const [aside, setAside] = useState(false);
  /** The text field they are in, since when, and whether that has put the tour aside */
  const typing = useRef<{ field: Element | null; since: number; aside: boolean }>({ field: null, since: 0, aside: false });
  /** What can be tapped besides the card and the bar */
  const open = useRef<HTMLElement | null>(null);
  const visit = useRef(0);

  const { steps } = chapter;
  const ended = at.index >= steps.length;
  const step: TourStep | undefined = steps[at.index];

  const land = useCallback((index: number, grace = 0) => {
    visit.current += 1;
    setAt({ index, visit: visit.current, grace });
    setLight('looking');
    setDoing(false);
  }, []);

  /** The nearest step before `index` that works with what is on the screen. */
  const before = useCallback(
    (index: number) => {
      let to = index - 1;
      while (to > 0 && steps[to].needs && !findTarget(steps[to].needs, family)) to -= 1;
      return Math.max(0, to);
    },
    [steps, family],
  );

  const place = useCallback(
    (index: number) => steps.slice(0, index + 1).reduce((path, s) => s.path ?? path, chapter.path ?? '/dashboard'),
    [steps, chapter.path],
  );

  // useLayoutEffect: what can be tapped must never be a step behind what is said
  useLayoutEffect(() => {
    if (!host) return;
    const mine = at.visit;
    const began = performance.now();
    const path = place(Math.min(at.index, steps.length - 1));
    const pathname = path.split('?')[0];
    let frame = 0;
    let stopped = false;
    let settled = false;
    let tries = 0;
    let sheetOpenFor = 0;
    let lastLook = began;
    let lastTick = began;
    /** How long the tour was aside: none of the waits below count that */
    let idle = 0;
    let armed = false;
    let everNeeded = false;
    let everLit = false;
    let goneSince: number | null = null;
    let awaySince: number | null = null;
    let usedAt: number | null = null;
    let last = '';
    let lastVars = '';
    let lastFormTop = '';
    const lookOf = makeLookOf();
    let sheetHeight = 0;
    let pointedAt = '';
    open.current = null;
    setReach(null);

    const finish = () => {
      if (stopped || visit.current !== mine) return;
      stopped = true;
      setDoneSteps((was) => new Set(was).add(at.index));
      land(at.index + 1, SHEET_GRACE);
    };
    const startOver = (index: number) => {
      stopped = true;
      land(index);
    };

    /** Brings the step about; true once it is all there, or never will be. */
    const settle = (now: number): boolean => {
      const waited = now - began;
      if (step?.needs ? window.location.pathname !== pathname : here() !== path) {
        // The member's own way there may already count: only the page matters to a step inside a view
        if (!step?.needs || waited > GONE) router.current.navigate(path);
        if (waited < GIVE_UP) return false;
      }
      const target = findTarget(step?.target, family);
      const modal = topModal();
      sheetOpenFor += Math.min(now - lastLook, LONG_FRAME);
      lastLook = now;
      // After the last try too, it gets a moment to go: Back must not find a form on its way out
      const patient = sheetOpenFor < at.grace + SHEET_TRIES * SHEET_GRACE;
      if (modal && !step?.needs && !(target && modal.contains(target)) && patient) {
        if (tries < SHEET_TRIES && sheetOpenFor >= at.grace + tries * SHEET_GRACE) {
          tries += 1;
          closeTopModal();
        }
        return false;
      }
      const missing = (step?.needs && !findTarget(step.needs, family)) || (step?.target && !target);
      if (missing && waited < GIVE_UP) return false;

      if (target) bringIntoView(target);
      const inSheet = topModal()?.contains(document.activeElement);
      if (inSheet) {
        setSaid(step ? `${chapter.name}, step ${at.index + 1} of ${steps.length}. ${step.title}. ${step.text}` : '');
      } else {
        setSaid('');
        card.current?.focus({ preventScroll: true });
      }
      if (step && holds(step.do, family)) setDoneSteps((was) => new Set(was).add(at.index));
      return true;
    };

    const bringIntoView = (target: HTMLElement) => {
      const ring = findTarget(step?.ring, family);
      if (topModal()?.contains(target)) {
        (ring ?? target).scrollIntoView?.({ block: 'nearest' });
        return;
      }
      if (lookOf(target).fixed) return;
      const view = viewBox(host);
      const page = pageBox(view, target);
      // With a button on a goal's card, the goal it is for
      const box = (target.closest('[data-tour-id]') ?? target).getBoundingClientRect();
      const room = (card.current?.offsetHeight ?? 0) + 32;
      const fits = box.top >= page.top + 12 && box.bottom <= page.bottom - 12;
      if (fits && (view.bottom - box.bottom >= room || box.top - view.top >= room)) return;
      const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      // Of a list too long to fit over the card, some of the top goes, to show more of what is under it
      const free = view.bottom - view.top - room;
      const tall = box.bottom - box.top;
      const cut = tall > free * 1.3 ? Math.min(tall - free, free / 4) : 0;
      window.scrollTo({ top: Math.max(0, window.scrollY + box.top - view.top - 16 + cut), behavior: calm ? 'auto' : 'smooth' });
    };

    /** Puts the light, the ring and the card where things are now. */
    const draw = () => {
      const target = findTarget(step?.target, family);
      const modal = topModal();
      // Something the member opened from the step itself, like a menu or "Are you sure?"
      const opened = step?.do && modal && !(target && modal.contains(target)) ? modal.querySelector<HTMLElement>('.MuiPaper-root') : null;
      const area = opened ?? target;
      open.current = step?.do ? area : null;
      setReach(open.current);
      setLight(!step?.target ? 'none' : area ? 'lit' : 'lost');

      // As a step lands its sheet is still opening, and making room for the card. The target is kept
      // in view until that is over; after that the member scrolls as they like.
      const sheet = area ? modal?.querySelector<HTMLElement>('.MuiPaper-root') : null;
      if (sheet && sheet.clientHeight !== sheetHeight) {
        sheetHeight = sheet.clientHeight;
        if (area !== sheet) [area, findTarget(step?.ring, family)].forEach((el) => el?.scrollIntoView?.({ block: 'nearest' }));
      }

      const ring = opened ? null : findTarget(step?.ring, family);
      // What the member did brought up the next thing to use, perhaps out of view
      const point = opened ? null : (ring ?? target);
      if (target && point && nameOf(point) !== pointedAt) {
        if (pointedAt) bringIntoView(target);
        pointedAt = nameOf(point);
      }

      const view = viewBox(host);
      const seen = area && clip(boxOf(area), modal || lookOf(area).fixed ? view : pageBox(view, area));
      // Not what is scrolled out of its sheet, or under the buttons of a dialog
      const scroller = area && lookOf(area).scroller;
      const lit = seen && scroller ? clip(seen, boxOf(scroller)) : seen;
      const around = ring && lit && whole(boxOf(ring), lit);
      const plain = !!area && !around && lookOf(area).radius === '0px';
      const size = { width: card.current?.offsetWidth ?? 0, height: card.current?.offsetHeight ?? 0 };
      const compact = !!modal && !ended;
      const next: Layout = {
        // A plain box gets some air and round corners
        lit: lit && grow(lit, around ? 0 : plain ? 6 : 1),
        radius: plain ? '16px' : area ? lookOf(area).radius : '',
        ring: around,
        ringRadius: around && ring ? lookOf(ring).radius : '',
        // On a phone it has its place over the sheet, whichever part of that is lit
        card: placeCard(sheet?.matches('.MuiDrawer-paperAnchorBottom') ? clip(boxOf(sheet), view) : lit, size, view, ring && boxOf(ring)),
        compact,
      };
      const root = document.documentElement.style;
      // Sheets are kept short enough to leave the card its place above them
      const room = compact ? `${view.top + EDGE + size.height + GAP}px` : '';
      // With all of a phone's form lit there is no place around it, so the form makes one
      const formTop = area && area === sheet && sheet.matches('.MuiDialog-paperFullScreen') ? `${EDGE + size.height + GAP}px` : '';
      const vars = [room, formTop];
      if (vars.join() !== lastVars) {
        lastVars = vars.join();
        // Setting one to nothing takes it off
        VARS.forEach((name, i) => root.setProperty(name, vars[i]));
      }
      // Chrome scrolls a form by itself when it gets shorter, past the field to use
      if (formTop !== lastFormTop) {
        lastFormTop = formTop;
        ring?.scrollIntoView?.({ block: 'nearest' });
      }
      const now = JSON.stringify(next);
      if (now !== last) {
        last = now;
        setLayout(next);
      }
    };

    /** Typing on a phone, from the tap on a field until the keyboard is gone. */
    const isTyping = (): boolean => {
      const on = document.activeElement;
      const field = on && !host.contains(on) && on.matches(TYPED_IN) ? on : null;
      if (field !== typing.current.field) typing.current = { ...typing.current, field, since: performance.now() };
      const moving = performance.now() - typing.current.since < KEYBOARD_MOVES;
      // Not for ever without a field: iOS can go on saying that a keyboard is there
      if (keyboardUp()) return !!field || (typing.current.aside && moving);
      return !!field && moving && window.matchMedia('(pointer: coarse)').matches;
    };

    const tick = () => {
      if (stopped) return;
      // The browser's Back, past the page practice started on
      if (window.location.pathname === '/tour') {
        stopped = true;
        void router.current.leave('/tour');
        return;
      }
      const wasAside = typing.current.aside;
      const isAside = isTyping();
      typing.current.aside = isAside;
      setAside(isAside);
      if (isAside) idle += performance.now() - lastTick;
      lastTick = performance.now();
      if (isAside) {
        frame = requestAnimationFrame(tick);
        return;
      }
      const now = lastTick - idle;
      const state = holds(step?.do, family);
      if (state === false) armed = true;
      if (state && armed) return finish();
      if (usedAt !== null && lastTick - usedAt > USED) return finish();

      if (!settled) settled = settle(now);
      if (settled) {
        const needed = step?.needs ? findTarget(step.needs, family) !== null : true;
        const target = findTarget(step?.target, family);
        if (step?.needs && needed) everNeeded = true;
        if (target) everLit = true;
        const gone = (everNeeded && !needed) || (everLit && !target);
        goneSince = gone ? (goneSince ?? now) : null;
        awaySince = window.location.pathname === pathname ? null : (awaySince ?? now);
        if (awaySince !== null && now - awaySince > GONE) return startOver(at.index);
        if (goneSince !== null && !needed && now - goneSince > GONE) return startOver(before(at.index));
        if (goneSince !== null && !topModal() && now - goneSince > TARGET_GONE) return startOver(at.index);
        // The phone scrolled to what was typed in
        if (wasAside && target) bringIntoView(target);
        draw();
      }
      frame = requestAnimationFrame(tick);
    };

    const done = step?.do;
    const stopListening = store.on((event) => {
      if (done && 'event' in done && event.by === store.meId && event.type === done.event && (done.if?.(event, family) ?? true)) finish();
    });
    // Caught on the way down: the app stops some clicks on their way up
    const isUse = ({ type, target }: Event) => {
      const on = target as Element;
      return !!done && 'used' in done && !!open.current?.contains(on) && !!findTarget(done.used, family)?.contains(on)
        && (type === 'input' || !on.matches(TYPED_IN));
    };
    const onUse = (event: Event) => {
      if (isUse(event)) usedAt = performance.now();
    };
    // A slider is let go anywhere: past its end, or beside it when moving it moved the page. A button
    // is not used by that, only by a click on it.
    let held = false;
    const onHold = (event: Event) => {
      held = event.type === 'pointerdown' && isUse(event) && !(event.target as Element).closest('button, a');
      if (held) usedAt = null;
    };
    const onLetGo = () => {
      if (held) usedAt = performance.now();
      held = false;
    };
    const listeners = { input: onUse, click: onUse, pointerdown: onHold, pointercancel: onHold, pointerup: onLetGo };
    Object.entries(listeners).forEach(([kind, listener]) => document.addEventListener(kind, listener, true));
    tick();
    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      stopListening();
      Object.entries(listeners).forEach(([kind, listener]) => document.removeEventListener(kind, listener, true));
    };
  }, [at, before, chapter.name, ended, family, host, land, place, setReach, step, steps, store]);

  // Dimmed parts ignore taps. Not with something laid over them, which would stop a sheet from scrolling.
  useEffect(() => {
    if (!host) return;
    const guard = (event: Event) => {
      const on = event.target as Element;
      if (isOurClick() || host.contains(on) || open.current?.contains(on)) return;
      if (on === document.documentElement) return; // the page's scrollbar
      if (on.closest?.('.MuiPopover-root, .MuiPopper-root') && open.current) return;
      // Nothing is dimmed while the tour is aside, so the tap has to do something: it brings it back
      if (event.type === 'click' && typing.current.aside) (typing.current.field as HTMLElement | null)?.blur();
      event.preventDefault();
      event.stopPropagation();
    };
    const kinds = ['pointerdown', 'mousedown', 'click'] as const;
    kinds.forEach((kind) => document.addEventListener(kind, guard, true));
    return () => {
      kinds.forEach((kind) => document.removeEventListener(kind, guard, true));
      setReach('page');
      VARS.forEach((name) => document.documentElement.style.removeProperty(name));
    };
  }, [host, setReach]);

  /** Does the step for the member, when what comes next cannot do without it. */
  const doIt = async (index: number) => {
    const mine = visit.current;
    const stillHere = () => visit.current === mine;
    const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const { how, ring, target } = steps[index];
    setDoing(true);
    if (how) {
      for (const action of how) {
        const name = 'click' in action ? action.click : action.fill;
        for (let i = 0; i < 20 && stillHere() && !findTarget(name, family); i++) await pause(50);
        const el = findTarget(name, family);
        if (stillHere() && el) act(action, el);
        await pause(50);
      }
    } else {
      for (let i = 0; i < 4 && stillHere(); i++) {
        const el = findTarget(ring ?? target, family);
        if (el) act({ click: ring ?? target! }, el);
        await pause(SHEET_GRACE);
      }
    }
    // It finishes as it does by hand; if it did not, the tour goes on all the same
    for (let i = 0; i < 20 && stillHere(); i++) await pause(50);
    if (stillHere()) land(index + 1);
  };

  const next = () => {
    if (doing) return;
    const after = steps[at.index + 1];
    const opens = after?.needs && !findTarget(after.needs, family);
    const repeat = doneSteps.has(at.index) && !opens;
    if (step?.do && !repeat && light !== 'lost' && (opens || step.skipDoesIt)) void doIt(at.index);
    else land(at.index + 1);
  };
  const back = () => {
    if (!doing) land(before(at.index));
  };

  return { host, card, index: at.index, step, ended, light, layout, aside, said, next, back, doneBefore: doneSteps.has(at.index), visit: at.visit };
}
