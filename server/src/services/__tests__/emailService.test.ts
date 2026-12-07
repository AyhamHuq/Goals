export {};

// The module under test logs through ../logger. Swap in a real logger that records every line
// (JSON text) so tests can assert on what was, and was not, written.
const mockLogLines: string[] = [];
jest.mock('../../logger', () => {
  const actual = jest.requireActual('../../logger');
  return {
    ...actual,
    logger: actual.createLogger({
      level: 'trace',
      destination: { write: (line: string) => mockLogLines.push(line) },
    }),
  };
});

const ENV_KEYS = ['NODE_ENV', 'RESEND_API_KEY', 'EMAIL_FROM'] as const;
const saved: Record<string, string | undefined> = {};
const fetchMock = jest.fn();
const realFetch = global.fetch;

beforeEach(() => {
  ENV_KEYS.forEach((k) => {
    saved[k] = process.env[k];
    delete process.env[k];
  });
  process.env.NODE_ENV = 'test';
  fetchMock.mockReset();
  mockLogLines.length = 0;
  global.fetch = fetchMock as unknown as typeof fetch;
  jest.resetModules();
});
afterEach(() => {
  ENV_KEYS.forEach((k) => {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  });
  global.fetch = realFetch;
  jest.restoreAllMocks();
});

function load() {
  return jest.requireActual('../emailService') as typeof import('../emailService');
}
function loadTemplates() {
  return jest.requireActual('../emailTemplates') as typeof import('../emailTemplates');
}

const message = {
  to: 'a@example.com',
  subject: 'Reset your password',
  html: '<p>Hi</p>',
  text: 'Hi http://localhost:5173/reset-password?token=abc',
};

// Everything the module logged (each line is JSON), joined: assertions look for or rule out substrings
const loggedOutput = () => mockLogLines.join(' ');

describe('sendEmail', () => {
  it('does nothing but log when email is not configured', async () => {
    const { sendEmail } = load();
    await sendEmail(message);
    expect(fetchMock).not.toHaveBeenCalled();
    const logged = loggedOutput();
    expect(logged).toContain('Reset your password');
    expect(logged).toContain('a***@example.com');
    expect(logged).not.toContain('a@example.com');
  });

  it('masks the recipient in the log even outside development', async () => {
    process.env.NODE_ENV = 'production';
    const { sendEmail } = load();
    await sendEmail({ ...message, to: 'alice.smith@example.com' });
    const logged = loggedOutput();
    expect(logged).toContain('a***@example.com');
    expect(logged).not.toContain('alice.smith');
  });

  it('masks the recipient when Resend rejects the email or the network fails', async () => {
    process.env.RESEND_API_KEY = 're_123';
    process.env.EMAIL_FROM = 'Family Goals <noreply@ayhamhuq.com>';
    fetchMock.mockResolvedValueOnce({ ok: false, status: 403, text: async () => 'nope' });
    const { sendEmail } = load();
    await sendEmail(message);
    fetchMock.mockRejectedValueOnce(new Error('network down'));
    await sendEmail(message);
    const logged = loggedOutput();
    expect(logged).toContain('a***@example.com');
    expect(logged).not.toContain('a@example.com');
  });

  it('never logs a reset link outside development, in any branch', async () => {
    process.env.NODE_ENV = 'production';
    const { sendEmail } = load();
    await sendEmail(message);
    process.env.RESEND_API_KEY = 're_123';
    process.env.EMAIL_FROM = 'Family Goals <noreply@ayhamhuq.com>';
    jest.resetModules();
    fetchMock.mockRejectedValue(new Error('network down'));
    await load().sendEmail(message);
    const everything = loggedOutput();
    expect(everything).not.toContain('token=abc');
  });

  describe('maskEmail', () => {
    it.each([
      ['a@example.com', 'a***@example.com'],
      ['alice@example.com', 'a***@example.com'],
      ['Alice.Smith+tag@sub.example.co.uk', 'A***@sub.example.co.uk'],
      ['not-an-email', '***'],
      ['@example.com', '***@example.com'],
      ['', '***'],
    ])('masks %s as %s', (input, expected) => {
      expect(load().maskEmail(input)).toBe(expected);
    });
  });

  it('prints the text body in development so links can be clicked locally', async () => {
    process.env.NODE_ENV = 'development';
    const { sendEmail } = load();
    await sendEmail(message);
    expect(loggedOutput()).toContain('reset-password?token=abc');
  });

  it('does not print the body outside development', async () => {
    const { sendEmail } = load();
    await sendEmail(message);
    expect(loggedOutput()).not.toContain('token=abc');
  });

  it('does nothing when only the API key is set (no sender address)', async () => {
    process.env.RESEND_API_KEY = 're_123';
    const { sendEmail } = load();
    await sendEmail(message);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('posts to the Resend API when configured', async () => {
    process.env.RESEND_API_KEY = 're_123';
    process.env.EMAIL_FROM = 'Family Goals <noreply@ayhamhuq.com>';
    fetchMock.mockResolvedValue({ ok: true, status: 200, text: async () => '{}' });
    const { sendEmail } = load();
    await sendEmail(message);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer re_123');
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(init.body)).toEqual({
      from: 'Family Goals <noreply@ayhamhuq.com>',
      to: ['a@example.com'],
      subject: 'Reset your password',
      html: '<p>Hi</p>',
      text: message.text,
    });
  });

  it('sends the one-click List-Unsubscribe headers when the email has an unsubscribe link', async () => {
    process.env.RESEND_API_KEY = 're_123';
    process.env.EMAIL_FROM = 'Family Goals <noreply@ayhamhuq.com>';
    fetchMock.mockResolvedValue({ ok: true, status: 200, text: async () => '{}' });
    await load().sendEmail({ ...message, listUnsubscribeUrl: 'https://goals.example.com/api/notifications/unsubscribe?token=t' });

    expect(JSON.parse(fetchMock.mock.calls[0][1].body).headers).toEqual({
      'List-Unsubscribe': '<https://goals.example.com/api/notifications/unsubscribe?token=t>',
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    });
  });

  it('logs but does not throw when the API returns an error', async () => {
    process.env.RESEND_API_KEY = 're_123';
    process.env.EMAIL_FROM = 'Family Goals <noreply@ayhamhuq.com>';
    fetchMock.mockResolvedValue({ ok: false, status: 403, text: async () => 'domain not verified' });
    const { sendEmail } = load();
    await expect(sendEmail(message)).resolves.toBeUndefined();
    expect(loggedOutput()).toContain('403');
  });

  it('masks an address that Resend echoes back in its error text', async () => {
    process.env.RESEND_API_KEY = 're_123';
    process.env.EMAIL_FROM = 'Family Goals <noreply@ayhamhuq.com>';
    fetchMock.mockResolvedValue({
      ok: false,
      status: 422,
      text: async () => '{"message":"Invalid `to` field: alice.smith@example.com"}',
    });
    await load().sendEmail(message);
    expect(loggedOutput()).toContain('a***@example.com');
    expect(loggedOutput()).not.toContain('alice.smith');
  });

  it('logs but does not throw when the network call fails', async () => {
    process.env.RESEND_API_KEY = 're_123';
    process.env.EMAIL_FROM = 'Family Goals <noreply@ayhamhuq.com>';
    fetchMock.mockRejectedValue(new Error('network down'));
    const { sendEmail } = load();
    await expect(sendEmail(message)).resolves.toBeUndefined();
    expect(JSON.parse(mockLogLines[mockLogLines.length - 1])).toMatchObject({ level: 'error', msg: 'failed to send email' });
  });
});

describe('goals_email_sent_total', () => {
  // Modules are reset before each test, so read the same registry the service just used
  async function count(outcome: string) {
    const { registry } = jest.requireActual('../../metrics') as typeof import('../../metrics');
    const metric = (await registry.getMetricsAsJSON()).find((m) => m.name === 'goals_email_sent_total');
    return metric?.values.find((v) => v.labels.outcome === outcome)?.value;
  }
  const configure = () => {
    process.env.RESEND_API_KEY = 're_123';
    process.env.EMAIL_FROM = 'Family Goals <noreply@ayhamhuq.com>';
  };

  it('counts skipped when email is not configured', async () => {
    await load().sendEmail(message);
    expect(await count('skipped')).toBe(1);
    expect(await count('sent')).toBeUndefined();
  });

  it('counts sent when Resend accepts the email', async () => {
    configure();
    fetchMock.mockResolvedValue({ ok: true, status: 200, text: async () => '{}' });
    await load().sendEmail(message);
    expect(await count('sent')).toBe(1);
  });

  it('counts failed when Resend rejects the email', async () => {
    configure();
    fetchMock.mockResolvedValue({ ok: false, status: 403, text: async () => 'nope' });
    await load().sendEmail(message);
    expect(await count('failed')).toBe(1);
    expect(await count('sent')).toBeUndefined();
  });

  it('counts failed when the network call throws', async () => {
    configure();
    fetchMock.mockRejectedValue(new Error('network down'));
    await load().sendEmail(message);
    expect(await count('failed')).toBe(1);
  });
});

describe('email templates', () => {
  it('builds a reset-password email containing the link in html and text', () => {
    const { resetPasswordEmail } = loadTemplates();
    const url = 'https://goals.example.com/api/auth/reset-password/tok?callbackURL=%2Freset-password';
    const m = resetPasswordEmail(url);
    expect(m.subject).toBe('Reset your password');
    expect(m.html).toContain(`href="${url}"`);
    expect(m.text).toContain(url);
    expect(m.html).toContain('Family Goals');
  });

  it('builds a verify-email email and escapes the link in html', () => {
    const { verifyEmailEmail } = loadTemplates();
    const m = verifyEmailEmail('https://x.test/v?a=1&b="2"');
    expect(m.subject).toBe('Verify your email');
    expect(m.html).toContain('a=1&amp;b=&quot;2&quot;');
    expect(m.text).toContain('https://x.test/v?a=1&b="2"');
  });
});
