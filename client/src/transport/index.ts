import { createLocalTransport } from './localTransport';
import { createPeerTransport } from './peerTransport';
import { createSocketTransport } from './socketTransport';
import type { BackendInfo, GameTransport, TransportHandlers, TransportMode } from './types';

export * from './types';

const DETECT_TIMEOUT_MS = 2500;

export function createTransport(mode: TransportMode, handlers: TransportHandlers): GameTransport {
  switch (mode) {
    case 'socket':
      return createSocketTransport(handlers);
    case 'peer':
      return createPeerTransport(handlers);
    case 'local':
      return createLocalTransport(handlers);
  }
}

export async function detectBackend(): Promise<BackendInfo> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), DETECT_TIMEOUT_MS);

  try {
    const response = await fetch('/api/info', {
      method: 'GET',
      signal: controller.signal,
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });

    if (!response.ok) {
      return { available: false, lanUrls: [] };
    }

    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return { available: false, lanUrls: [] };
    }

    const data = (await response.json()) as {
      port?: unknown;
      lanUrls?: unknown;
      rooms?: unknown;
    };

    if (!data || !Array.isArray(data.lanUrls)) {
      return { available: false, lanUrls: [] };
    }

    const lanUrls = data.lanUrls.filter((item): item is string => typeof item === 'string');
    return {
      available: true,
      lanUrls,
      port: typeof data.port === 'number' ? data.port : undefined,
      rooms: typeof data.rooms === 'number' ? data.rooms : undefined,
    };
  } catch {
    return { available: false, lanUrls: [] };
  } finally {
    window.clearTimeout(timer);
  }
}
