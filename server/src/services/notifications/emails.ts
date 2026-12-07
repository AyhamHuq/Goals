/**
 * The notification emails: the Sunday recap, the lapse journey's day 7 and 14, and the planning
 * journey's day 7. Each returns `EmailContent` for a Message with channel 'email'.
 *
 * The layout is the redesign's email card: a centered 560px card on a light background, the app
 * name, a headline and subline, then the content blocks, one button and a muted footer that says
 * why you got it and links to the one-click unsubscribe and to My notifications. Table-based HTML
 * with inline styles (mail clients ignore most CSS), every member-supplied string escaped, and a
 * plain-text twin with the same content. One voice: plain and direct, no exclamation marks, no guilt.
 *
 * The input shapes are the contract the trigger PRs build against: change them only additively.
 */
import { escapeHtml as esc } from '../emailTemplates';
import { appOrigin } from '../manageService';
import { fmt, unitFor } from './composer';
import { CATEGORY_LABEL, unsubscribeUrl } from './unsubscribe';
import type { Category, EmailContent, GoalFacts } from './types';

export interface RecapEmailInput {
  userId: string;
  name: string;
  /** e.g. "Nov 9 – 15" */
  weekLabel: string;
  daysLogged: number;
  streak: number;
  goals: GoalFacts[];
  /** e.g. "Thursday", with one sentence about it */
  bestDay?: { day: string; note: string };
  /** Plain sentences about the group's week: finishes, cheers. Never who hasn't logged. */
  family: string[];
  groupName: string;
}

export interface LapseEmailInput {
  userId: string;
  step: 'd7' | 'd14';
  name: string;
  goals: GoalFacts[];
  /** The smallest useful log for the button, e.g. "5 pages" */
  smallStep?: string;
}

export interface PlanningEmailInput {
  userId: string;
  name: string;
  /** e.g. "December" */
  monthLabel: string;
  lastMonth: { done: number; total: number; label: string };
  suggestions: { title: string; target: number; unit: string }[];
}

export { unsubscribeUrl };

// ── Layout ───────────────────────────────────────────────────────────────────

// Colors mirror client/src/theme/tokens.ts (primary #6C5CE7, text #1A1A2E)
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const PRIMARY = '#6C5CE7';
const TEXT = '#1A1A2E';
const MUTED = '#6B7280';
const TRACK = '#E8E6FB';
const LINE = '#EEEDF7';

/** A block of the email in both formats. */
interface Block {
  html: string;
  text: string[];
}

interface CardInput {
  userId: string;
  category: Category;
  headline: string;
  subline?: string;
  blocks: Block[];
  button: { label: string; url: string };
}

const row = (inner: string, padding = '0 0 20px') =>
  `<tr><td style="padding:${padding};font-family:${FONT};color:${TEXT};">${inner}</td></tr>`;

function section(title: string, inner: string): string {
  return row(
    `<p style="margin:0 0 8px;font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:${MUTED};">${esc(title)}</p>${inner}`,
  );
}

/** Paragraphs of plain sentences. */
function paragraphs(lines: string[]): Block {
  return {
    html: row(lines.map((l) => `<p style="margin:0 0 8px;font-size:16px;line-height:1.5;">${esc(l)}</p>`).join('')),
    text: lines,
  };
}

/** Big numbers side by side: "5 of 7 days logged", "12 day streak". */
function stats(items: { value: string; label: string }[]): Block {
  const cells = items
    .map(
      (s) =>
        `<td valign="top" style="padding:0 24px 0 0;font-family:${FONT};"><div style="font-size:28px;font-weight:700;line-height:1.2;color:${TEXT};">${esc(s.value)}</div><div style="font-size:13px;color:${MUTED};">${esc(s.label)}</div></td>`,
    )
    .join('');
  return {
    html: row(`<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>${cells}</tr></table>`),
    text: [items.map((s) => `${s.value} ${s.label}`).join(' · ')],
  };
}

/** "120 / 300 pages" */
const progressText = (g: Pick<GoalFacts, 'done' | 'target' | 'unit'>) => `${fmt(g.done)} / ${fmt(g.target)} ${unitFor(g.target, g.unit)}`;

/** A slim progress bar made of table cells (width is a percentage, clamped to 0-100). */
function bar(percentage: number): string {
  const pct = Math.max(0, Math.min(100, Math.round(Number.isFinite(percentage) ? percentage : 0)));
  const fill = pct > 0 ? `<td width="${pct}%" height="6" bgcolor="${PRIMARY}" style="background:${PRIMARY};font-size:0;line-height:0;">&nbsp;</td>` : '';
  const rest = pct < 100 ? `<td width="${100 - pct}%" height="6" style="font-size:0;line-height:0;">&nbsp;</td>` : '';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${TRACK}" style="background:${TRACK};border-radius:3px;"><tr>${fill}${rest}</tr></table>`;
}

/** One row per goal: its name, "done / target unit" and a slim bar. */
function goalRows(title: string, goals: GoalFacts[]): Block | null {
  if (goals.length === 0) return null;
  const html = goals
    .map(
      (g) =>
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 14px;"><tr>` +
        `<td style="font-family:${FONT};font-size:15px;font-weight:600;color:${TEXT};">${esc(g.title)}</td>` +
        `<td align="right" style="font-family:${FONT};font-size:14px;color:${MUTED};">${esc(progressText(g))}</td>` +
        `</tr><tr><td colspan="2" style="padding-top:6px;">${bar(g.percentage)}</td></tr></table>`,
    )
    .join('');
  return { html: section(title, html), text: [title, ...goals.map((g) => `${g.title}: ${progressText(g)}`)] };
}

/** A short list of plain lines under a small heading. */
function listBlock(title: string, lines: string[]): Block | null {
  if (lines.length === 0) return null;
  const html = lines.map((l) => `<p style="margin:0 0 6px;font-size:15px;line-height:1.5;">${esc(l)}</p>`).join('');
  return { html: section(title, html), text: [title, ...lines.map((l) => `- ${l}`)] };
}

function callout(title: string, day: string, note: string): Block {
  return {
    html: row(
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#F4F3FF" style="background:#F4F3FF;border-radius:12px;"><tr><td style="padding:14px 16px;font-family:${FONT};color:${TEXT};">` +
        `<p style="margin:0 0 4px;font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:${MUTED};">${esc(title)}</p>` +
        `<p style="margin:0;font-size:15px;line-height:1.5;"><strong>${esc(day)}.</strong> ${esc(note)}</p></td></tr></table>`,
    ),
    text: [title, `${day}. ${note}`],
  };
}

function card({ userId, category, headline, subline, blocks, button }: CardInput): EmailContent & { listUnsubscribeUrl: string } {
  const unsubscribe = unsubscribeUrl(userId, category);
  const settings = `${appOrigin()}/?notifications=1`;
  const why = `You get this because ${CATEGORY_LABEL[category] ?? 'this'} is on.`;

  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(headline)}</title></head>
<body style="margin:0;padding:0;background:#F4F3FF;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#F4F3FF" style="background:#F4F3FF;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFFFFF" style="max-width:560px;background:#FFFFFF;border-radius:16px;">
<tr><td style="padding:32px 32px 8px;font-family:${FONT};">
<p style="margin:0 0 20px;font-size:14px;font-weight:700;color:${PRIMARY};letter-spacing:0.02em;">Family Goals</p>
<h1 style="margin:0 0 6px;font-size:28px;line-height:1.25;color:${TEXT};">${esc(headline)}</h1>
${subline ? `<p style="margin:0;font-size:15px;color:${MUTED};">${esc(subline)}</p>` : ''}
</td></tr>
<tr><td style="padding:24px 32px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${blocks.map((b) => b.html).join('\n')}
${row(`<a href="${esc(button.url)}" style="display:inline-block;background:${PRIMARY};color:#FFFFFF;text-decoration:none;font-weight:700;font-size:16px;padding:14px 28px;border-radius:12px;">${esc(button.label)}</a>`, '4px 0 8px')}
</table></td></tr>
<tr><td style="padding:16px 32px 28px;border-top:1px solid ${LINE};font-family:${FONT};font-size:12px;line-height:1.6;color:${MUTED};">
${esc(why)}<br><a href="${esc(unsubscribe)}" style="color:${MUTED};text-decoration:underline;">Turn off this email</a> &middot; <a href="${esc(settings)}" style="color:${MUTED};text-decoration:underline;">Change what you get</a>
</td></tr>
</table>
</td></tr></table>
</body>
</html>`;

  const text = [
    'Family Goals',
    '',
    headline,
    ...(subline ? [subline] : []),
    '',
    ...blocks.flatMap((b) => [...b.text, '']),
    `${button.label}: ${button.url}`,
    '',
    why,
    `Turn off this email: ${unsubscribe}`,
    `Change what you get: ${settings}`,
  ].join('\n');

  return { subject: '', html, text, listUnsubscribeUrl: unsubscribe };
}

const open = () => `${appOrigin()}/`;

// ── The emails ───────────────────────────────────────────────────────────────

export function recapEmail(input: RecapEmailInput): EmailContent {
  const days = `${input.daysLogged} of 7`;
  const blocks: (Block | null)[] = [
    stats([
      { value: days, label: 'days logged' },
      ...(input.streak > 0 ? [{ value: String(input.streak), label: 'day streak' }] : []),
    ]),
    goalRows('Your goals', input.goals),
    input.bestDay ? callout('Best day', input.bestDay.day, input.bestDay.note) : null,
    listBlock(input.groupName ? `Your family · ${input.groupName}` : 'Your family', input.family),
  ];
  return {
    ...card({
      userId: input.userId,
      category: 'recap',
      headline: `Your week, ${input.name}`,
      subline: input.weekLabel,
      blocks: blocks.filter((b): b is Block => b !== null),
      button: { label: 'Plan this week in Goals', url: open() },
    }),
    subject: `Your week: ${input.daysLogged} of 7 days logged`,
  };
}

export function lapseEmail(input: LapseEmailInput): EmailContent {
  if (input.step === 'd7') {
    const blocks: (Block | null)[] = [
      paragraphs(['Pick up where you left off. Here is where your goals stand.']),
      goalRows('Where they stand', input.goals),
    ];
    return {
      ...card({
        userId: input.userId,
        category: 'welcome_back',
        headline: `Your goals are still here, ${input.name}`,
        blocks: blocks.filter((b): b is Block => b !== null),
        button: { label: input.smallStep ? `Log ${input.smallStep}` : 'Open Goals', url: open() },
      }),
      subject: `Your goals are still here, ${input.name}`,
    };
  }
  return {
    ...card({
      userId: input.userId,
      category: 'welcome_back',
      headline: "We'll go quiet for now",
      blocks: [paragraphs(["Your goals and history are saved; we've paused reminders until you log again."])],
      button: { label: 'Open Goals', url: open() },
    }),
    subject: "We'll go quiet for now",
  };
}

export function planningEmail(input: PlanningEmailInput): EmailContent {
  const { lastMonth } = input;
  const blocks: (Block | null)[] = [
    lastMonth.total > 0
      ? paragraphs([`${lastMonth.label}: ${lastMonth.done} of ${lastMonth.total} ${lastMonth.total === 1 ? 'goal' : 'goals'} done.`])
      : null,
    listBlock(
      'Suggested goals',
      input.suggestions.map((s) => `${s.title}: ${fmt(s.target)} ${unitFor(s.target, s.unit)}`),
    ),
  ];
  const headline = `Your ${input.monthLabel}, ready to go`;
  return {
    ...card({
      userId: input.userId,
      category: 'planning',
      headline,
      blocks: blocks.filter((b): b is Block => b !== null),
      button: { label: `Plan ${input.monthLabel}`, url: open() },
    }),
    subject: headline,
  };
}
