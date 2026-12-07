/**
 * The push for an event (a like, a join request, a challenge...): the composer's words wrapped in a
 * Message with the event's dedupe key. Call sites pass the kind and its typed input; the title,
 * body, deep link and any buttons come from compose().
 */
import { compose, type ComposableKind, type ComposerInputs } from './composer';
import { eventMessage } from './dispatcher';
import type { Message } from './types';

/** `extra` (a goal, an admin, a different `sentFor`) wins over what the composer set. */
export function composedEvent<K extends ComposableKind>(
  kind: K,
  dedupeKey: string,
  input: ComposerInputs[K],
  extra: Partial<Message> = {},
): Message {
  const { title, body, url, tag, actions } = compose(kind, input);
  return eventMessage(kind, dedupeKey, title, body, {
    url,
    ...(tag ? { tag } : {}),
    ...(actions ? { actions } : {}),
    ...extra,
  });
}
