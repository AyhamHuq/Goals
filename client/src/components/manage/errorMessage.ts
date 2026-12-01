import axios from 'axios';

/** The server's `error` text for a failed request, or the fallback. */
export function errorMessage(err: unknown, fallback: string): string {
  if (axios.isAxiosError(err) && typeof err.response?.data?.error === 'string') {
    return err.response.data.error;
  }
  return fallback;
}
