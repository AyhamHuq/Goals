import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';
import { fireEvent } from '@testing-library/react';
import { it } from '../../../practice/__tests__/app';
import { watchNetwork } from '../../../practice/__tests__/helpers';
import schedules from '../chapters/schedules';
import { endTest, press, startChapter, startTest, stepShown } from './setup';

/*
 * Moving the schedule slider makes the curve above it taller, which pushes the slider down. The press
 * is then let go beside the slider, and the browser gives the click to the box around both.
 */

const { server } = watchNetwork();
beforeAll(() => server.listen());
afterAll(() => server.close());
beforeEach(() => startTest(server));
afterEach(() => endTest(server));

it('dragging the slider is enough, wherever it is let go', async () => {
  await startChapter(schedules);
  for (const { title } of schedules.steps) {
    await stepShown(title);
    if (title === 'Steady or aggressive?') break;
    await press(/^(Next|Skip this step)$/);
  }
  const slider = document.querySelector<HTMLElement>('[data-tour="schedule-slider"] .MuiSlider-root')!;
  slider.getBoundingClientRect = vi.fn(() => new DOMRect(0, 0, 100, 40));
  fireEvent.mouseDown(slider, { button: 0, buttons: 1, clientX: 60, clientY: 20 });
  fireEvent.mouseUp(document.body, { clientX: 60, clientY: 60 });
  fireEvent.click(slider.closest('[data-tour="schedule-pace"]')!);
  await stepShown('Add a rest day');
});
