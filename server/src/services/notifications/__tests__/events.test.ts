import { composedEvent } from '../events';

describe('composedEvent', () => {
  it("wraps the composer's words in an event message with the dedupe key and deep link", () => {
    const msg = composedEvent('join_request', 'join_request:r1', { requesterName: 'Sam', groupName: 'The Huqs' });
    expect(msg).toMatchObject({
      kind: 'join_request',
      channel: 'push',
      dedupeKey: 'join_request:r1',
      title: 'New join request',
      body: 'Sam would like to join The Huqs.',
      url: '/members',
    });
  });

  it('lets the extras win over the composer', () => {
    const msg = composedEvent('like', 'like:g1', { likerName: 'Sam', goalTitle: 'Read' }, { goalId: 'g1', url: '/x' });
    expect(msg.goalId).toBe('g1');
    expect(msg.url).toBe('/x');
    expect(msg.title).toBe('Sam liked your progress');
  });
});
