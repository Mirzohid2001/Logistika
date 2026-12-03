import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openPublicOrderTrackingChannel, publicOrderTrackingSocketUrl } from './publicOrderTracking';

class FakeSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static instances: FakeSocket[] = [];
  readyState = FakeSocket.CONNECTING;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(public url: string) {
    FakeSocket.instances.push(this);
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.readyState = FakeSocket.CLOSED;
    this.onclose?.();
  }
  open() {
    this.readyState = FakeSocket.OPEN;
    this.onopen?.();
  }
  receive(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }
}

const flush = () => vi.advanceTimersByTimeAsync(0);

describe('public order tracking socket', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeSocket.instances = [];
    vi.stubGlobal('WebSocket', FakeSocket);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('connects without a ticket using the share token path', () => {
    const token = '11111111-2222-3333-4444-555555555555';
    expect(publicOrderTrackingSocketUrl(token)).toBe(
      `ws://${window.location.host}/ws/orders/share/${token}/tracking/`,
    );
  });

  it('forwards location_update and reconnects after close', async () => {
    const onEvent = vi.fn();
    const onConnectionChange = vi.fn();
    const channel = openPublicOrderTrackingChannel({
      token: '11111111-2222-3333-4444-555555555555',
      onEvent,
      onPoll: vi.fn(),
      onConnectionChange,
    });
    await flush();
    FakeSocket.instances[0].open();
    expect(onConnectionChange).toHaveBeenCalledWith(true);

    FakeSocket.instances[0].receive({ type: 'location_update', order_id: 3, lat: 41, lng: 69 });
    expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'location_update', lat: 41 }));

    FakeSocket.instances[0].close();
    expect(onConnectionChange).toHaveBeenLastCalledWith(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(FakeSocket.instances.length).toBeGreaterThan(1);
    channel.stop();
  });
});
