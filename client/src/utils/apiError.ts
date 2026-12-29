import axios from 'axios';

/** The server's own message for a failed call (409 "name taken", 400 "unknown unit"), or a fallback. */
export function errorMessage(err: unknown, fallback: string): string {
  if (axios.isAxiosError(err) && typeof err.response?.data?.error === 'string') return err.response.data.error;
  return fallback;
}
