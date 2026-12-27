export const WS_PROTOCOL =
  window.location.protocol === 'https:' ? 'wss:' : 'ws:';

export const WS_URL =
  import.meta.env.VITE_WS_URL ||
  `${WS_PROTOCOL}//${window.location.host}/ws`;
