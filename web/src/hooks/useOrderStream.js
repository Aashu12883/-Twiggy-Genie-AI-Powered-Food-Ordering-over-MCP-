import { useEffect, useRef } from 'react';
import { streamSse } from '../api.js';

/** Live order updates (G3): subscribes to /api/orders-stream and calls onOrder(order) on every status change. */
export default function useOrderStream(onOrder) {
  const cb = useRef(onOrder);
  cb.current = onOrder;
  useEffect(() => {
    const ctrl = new AbortController();
    let stopped = false;
    const connect = async () => {
      while (!stopped) {
        try {
          await streamSse('/api/orders-stream', { signal: ctrl.signal, onEvent: (o) => cb.current(o) });
        } catch {
          /* network blip or server restart — reconnect below */
        }
        if (!stopped) await new Promise((r) => setTimeout(r, 3000));
      }
    };
    connect();
    return () => {
      stopped = true;
      ctrl.abort();
    };
  }, []);
}
