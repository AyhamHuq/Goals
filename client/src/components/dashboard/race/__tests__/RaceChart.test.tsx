import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import RaceChart, { RaceLine } from '../RaceChart';

const chart = (lines: RaceLine[]) =>
  render(<RaceChart lines={lines} startLabel="Dec 1" endLabel="Today" ariaLabel="Race" />);

const yOf = (el: Element) => Number(el.getAttribute('y'));

describe('RaceChart', () => {
  it('draws five grid lines labelled in nice steps', () => {
    chart([{ id: 'a', name: 'Layla', isMe: false, values: [50, 120, 186] }]);
    const svg = screen.getByRole('img', { name: 'Race' });
    // 186 / 4 = 46.5 -> a step of 50
    for (const label of ['0', '50', '100', '150', '200']) {
      expect(svg.textContent).toContain(label);
    }
    expect(svg.querySelectorAll('line')).toHaveLength(5);
  });

  it('shows progress of either sign inside the plotting area', () => {
    chart([{ id: 'me', name: 'You', isMe: true, values: [0, -3, 2] }]);
    const svg = screen.getByRole('img', { name: 'Race' });
    const grid = [...svg.querySelectorAll('line')].map((line) => Number(line.getAttribute('y1')));
    const [zero, negative, positive] = svg.querySelector('polyline')!.getAttribute('points')!
      .split(' ').map((point) => Number(point.split(',')[1]));
    expect(positive).toBeLessThan(zero);
    expect(negative).toBeGreaterThan(zero);
    expect(positive).toBeGreaterThanOrEqual(Math.min(...grid));
    expect(negative).toBeLessThanOrEqual(Math.max(...grid));
  });

  it('draws you thicker and darker than the others', () => {
    chart([
      { id: 'a', name: 'Layla', isMe: false, values: [1, 2] },
      { id: 'me', name: 'You', isMe: true, values: [1, 3] },
    ]);
    const [other, mine] = Array.from(document.querySelectorAll('polyline'));
    expect(other.getAttribute('stroke-width')).toBe('1.5');
    expect(mine.getAttribute('stroke-width')).toBe('2.5');
    expect(mine.getAttribute('stroke')).not.toBe(other.getAttribute('stroke'));
  });

  it('draws your line last, so it is on top', () => {
    chart([
      { id: 'me', name: 'You', isMe: true, values: [1, 3] },
      { id: 'a', name: 'Layla', isMe: false, values: [1, 2] },
    ]);
    const widths = Array.from(document.querySelectorAll('polyline')).map((p) => p.getAttribute('stroke-width'));
    expect(widths).toEqual(['1.5', '2.5']);
  });

  it('bolds your end label and keeps end labels at least 13px apart', () => {
    chart([
      { id: 'a', name: 'Layla', isMe: false, values: [10, 100] },
      { id: 'me', name: 'You', isMe: true, values: [10, 99] },
      { id: 'b', name: 'Omar', isMe: false, values: [10, 98] },
    ]);
    const you = screen.getByText('You 99');
    expect(you.getAttribute('font-weight')).toBe('700');
    const ys = ['Layla 100', 'You 99', 'Omar 98'].map((t) => yOf(screen.getByText(t))).sort((a, b) => a - b);
    expect(ys[1] - ys[0]).toBeGreaterThanOrEqual(13);
    expect(ys[2] - ys[1]).toBeGreaterThanOrEqual(13);
  });

  it('keeps labels inside the drawing', () => {
    chart([
      { id: 'a', name: 'A', isMe: false, values: [0, 0] },
      { id: 'b', name: 'B', isMe: false, values: [0, 0] },
      { id: 'c', name: 'C', isMe: false, values: [0, 0] },
    ]);
    for (const t of ['A 0', 'B 0', 'C 0']) {
      expect(yOf(screen.getByText(t))).toBeLessThanOrEqual(230);
    }
  });

  it('copes with a single day: a dot and a label, no line', () => {
    chart([
      { id: 'a', name: 'Layla', isMe: false, values: [12] },
      { id: 'me', name: 'You', isMe: true, values: [7] },
    ]);
    expect(document.querySelectorAll('polyline')).toHaveLength(0);
    expect(document.querySelectorAll('circle')).toHaveLength(2);
    expect(screen.getByText('Layla 12')).toBeInTheDocument();
  });

  it('copes with nothing logged at all', () => {
    chart([
      { id: 'a', name: 'Layla', isMe: false, values: [0, 0, 0] },
      { id: 'me', name: 'You', isMe: true, values: [0, 0, 0] },
    ]);
    const svg = screen.getByRole('img', { name: 'Race' });
    expect(svg.textContent).toContain('4');
    expect(svg.innerHTML).not.toContain('NaN');
    expect(svg.innerHTML).not.toContain('Infinity');
  });

  it('copes with one person', () => {
    chart([{ id: 'me', name: 'You', isMe: true, values: [3, 5, 9] }]);
    expect(document.querySelectorAll('polyline')).toHaveLength(1);
    expect(screen.getByText('You 9')).toBeInTheDocument();
  });

  it('shows the x labels', () => {
    chart([{ id: 'me', name: 'You', isMe: true, values: [3, 5, 9] }]);
    expect(screen.getByText('Dec 1')).toBeInTheDocument();
    expect(screen.getByText('Today')).toBeInTheDocument();
  });
});
