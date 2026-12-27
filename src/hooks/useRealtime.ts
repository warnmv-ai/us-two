import { useEffect, useRef, useState, useCallback } from 'react';
import { getMemorySessionToken, isStaticHostMode } from '../lib/api.ts';

export type RealtimeEvent = Record<string, unknown> & { type: string };

export function useRealtime(enabled: boolean, onEvent: (event: RealtimeEvent) => void) {
  const wsRef = useRef<WebSocket | null>(null);
  const onEventRef = useRef(onEvent);
  const pendingQueueRef = useRef<string[]>([]);
  const reconnectTimerRef = useRef<number | null>(null);
  const retryCountRef = useRef(0);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  const send = useCallback((payload: RealtimeEvent) => {
    const raw = JSON.stringify(payload);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(raw);
    } else {
      // Buffer transient changes briefly during reconnect (capped)
      if (pendingQueueRef.current.length < 40 && payload.type !== 'cursor:move') {
        pendingQueueRef.current.push(raw);
      }
    }
  }, []);

  useEffect(() => {
    if (!enabled || isStaticHostMode()) return;
    const MAX_RETRIES = 6;
    let disposed = false;

    const connect = () => {
      if (disposed || wsRef.current) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        retryCountRef.current = 0;
        const token = getMemorySessionToken();
        if (token) {
          ws.send(JSON.stringify({ type: 'auth', token }));
        }
        setConnected(true);
        // Flush buffered messages
        while (pendingQueueRef.current.length > 0 && ws.readyState === WebSocket.OPEN) {
          const item = pendingQueueRef.current.shift();
          if (item) ws.send(item);
        }
      };

      ws.onmessage = (evt) => {
        try {
          const parsed = JSON.parse(String(evt.data)) as RealtimeEvent;
          onEventRef.current(parsed);
        } catch {
          // Ignore malformed event
        }
      };

      ws.onclose = () => {
        setConnected(false);
        wsRef.current = null;
        if (!disposed && retryCountRef.current < MAX_RETRIES) {
          const delay = Math.min(8000, 1000 * Math.pow(1.6, retryCountRef.current));
          retryCountRef.current += 1;
          reconnectTimerRef.current = window.setTimeout(connect, delay);
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    const handleOnline = () => {
      if (disposed) return;
      retryCountRef.current = 0;
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (!wsRef.current) connect();
    };

    connect();
    window.addEventListener('online', handleOnline);

    const pingInterval = window.setInterval(() => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'ping' }));
      }
    }, 25000);

    return () => {
      disposed = true;
      window.removeEventListener('online', handleOnline);
      window.clearInterval(pingInterval);
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) wsRef.current.close();
    };
  }, [enabled]);

  return { connected, send };
}
