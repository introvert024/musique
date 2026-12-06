import type { RemoteSessionCredentials } from '../../shared/types.js';

export function isLocalhostHost(): boolean {
  return (
    typeof window !== 'undefined' &&
    ['localhost', '127.0.0.1'].includes(window.location.hostname)
  );
}

export function resolveRemoteOrigin(lanHost?: string): string {
  if (typeof window === 'undefined') return 'https://musique-zeta.vercel.app';
  if (isLocalhostHost() && lanHost) {
    const portPart = window.location.port ? `:${window.location.port}` : '';
    return `${window.location.protocol}//${lanHost}${portPart}`;
  }
  return window.location.origin;
}

export function buildRemoteJoinUrl(
  session: RemoteSessionCredentials | null,
  lanHost?: string
): string {
  if (!session) return '';
  const origin = resolveRemoteOrigin(lanHost);
  return `${origin}/remote?session=${encodeURIComponent(
    session.sessionId
  )}&key=${encodeURIComponent(session.guestToken)}`;
}
