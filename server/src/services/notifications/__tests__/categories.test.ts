import {
  CATEGORIES,
  DEFAULT_CHANNELS,
  KIND_CATEGORY,
  USER_CATEGORIES,
  categoryOf,
  countsTowardCap,
  effectiveChannels,
  parseChannelOverrides,
} from '../categories';

describe('notification categories', () => {
  it('defaults match the My notifications design', () => {
    expect(DEFAULT_CHANNELS).toEqual({
      pace: { push: true, email: false },
      streak: { push: true, email: false },
      milestone: { push: true, email: false },
      family: { push: true, email: false },
      planning: { push: true, email: true },
      recap: { push: false, email: true },
      welcome_back: { push: true, email: true },
      group: { push: true, email: false },
    });
  });

  it('lets members change every category except group events', () => {
    expect(USER_CATEGORIES).toEqual(CATEGORIES.filter((c) => c !== 'group'));
  });

  it('maps every kind to a category', () => {
    for (const category of Object.values(KIND_CATEGORY)) expect(CATEGORIES).toContain(category);
    expect(categoryOf('pace_checkin')).toBe('pace');
    expect(categoryOf('like')).toBe('family');
    expect(categoryOf('nudge')).toBe('family');
    expect(categoryOf('join_request')).toBe('group');
    expect(categoryOf('lapse_d3')).toBe('welcome_back');
    expect(categoryOf('weekly_recap')).toBe('recap');
  });

  it('counts pushes toward the daily cap, except group events', () => {
    expect(countsTowardCap('pace', 'push')).toBe(true);
    expect(countsTowardCap('family', 'push')).toBe(true);
    expect(countsTowardCap('group', 'push')).toBe(false);
    expect(countsTowardCap('planning', 'email')).toBe(false);
  });

  describe('effectiveChannels', () => {
    it('is the defaults with no overrides', () => {
      expect(effectiveChannels({})).toEqual(DEFAULT_CHANNELS);
    });

    it('layers a member’s overrides over the defaults, one channel at a time', () => {
      const channels = effectiveChannels({ recap: { push: true }, pace: { push: false } });
      expect(channels.recap).toEqual({ push: true, email: true });
      expect(channels.pace).toEqual({ push: false, email: false });
      expect(channels.milestone).toEqual(DEFAULT_CHANNELS.milestone);
    });

    it('never lets an override turn group events off', () => {
      expect(effectiveChannels({ group: { push: false } } as never).group).toEqual(DEFAULT_CHANNELS.group);
    });
  });

  describe('parseChannelOverrides', () => {
    it('keeps known categories and boolean channels only', () => {
      expect(
        parseChannelOverrides({
          recap: { push: true, email: 'yes' },
          pace: { push: false, sms: true },
          unknown: { push: true },
          group: { push: false },
        }),
      ).toEqual({ recap: { push: true }, pace: { push: false } });
    });

    it('treats anything that is not an object as no overrides', () => {
      expect(parseChannelOverrides(null)).toEqual({});
      expect(parseChannelOverrides([])).toEqual({});
      expect(parseChannelOverrides('pace')).toEqual({});
    });
  });
});
