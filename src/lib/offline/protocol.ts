import { OFFLINE_PROTOCOL_VERSION } from '@/lib/shared/types';

// Protocol v2 is the only write protocol. The old environment switch for it is
// gone: v2 is always on, and protocol-v1 uploads get `426 Upgrade Required`.

// The ping endpoint advertises only the authoritative write protocol.
export function advertisedProtocolVersion(): 1 | 2 {
  return OFFLINE_PROTOCOL_VERSION;
}

export function advertisedSupportedProtocolVersions(): Array<1 | 2> {
  return [OFFLINE_PROTOCOL_VERSION];
}
