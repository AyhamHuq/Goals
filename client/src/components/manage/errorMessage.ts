import axios from 'axios';

/** The server's `error` text for a failed request, or the fallback. */
export function errorMessage(err: unknown, fallback: string): string {
  if (axios.isAxiosError(err) && typeof err.response?.data?.error === 'string') {
    return err.response.data.error;
  }
  return fallback;
}

/** Why a nudge was refused, for the toast. `not_now`: the member switched these off or hit their daily limit. */
export function nudgeFailureMessage(name: string, err: unknown): string {
  switch (errorMessage(err, '')) {
    case 'no_devices':
      return `${name} hasn't turned notifications on`;
    case 'already_nudged':
      return `${name} was already nudged today`;
    case 'not_now':
      return `${name} isn't taking nudges right now`;
    default:
      return 'Could not send the nudge';
  }
}
