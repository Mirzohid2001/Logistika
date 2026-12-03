import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api/client', () => ({
  api: vi.fn(async () => ({ ticket: 'T1', expires_in: 60 })),
}));

import { openOrderTrackingChannel, orderTrackingSocketUrl } from './orderTracking';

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

describe('order tracking socket', () => {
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

  it('connects to the mobile-compatible tracking path with ticket', () => {
    expect(orderTrackingSocketUrl(7, 'a b')).toBe(
      `ws://${window.location.host}/ws/orders/7/tracking/?ticket=a%20b`,
    );
  });

  it('forwards location_update and ignores pong', async () => {
    const onEvent = vi.fn();
    const onConnectionChange = vi.fn();
    const channel = openOrderTrackingChannel({
      orderId: 7,
      onEvent,
      onPoll: vi.fn(),
      onConnectionChange,
    });
    await flush();
    const socket = FakeSocket.instances[0];
    socket.open();
    expect(onConnectionChange).toHaveBeenCalledWith(true);

    socket.receive({ type: 'pong' });
    socket.receive({ type: 'location_update', order_id: 7, lat: 41.3, lng: 69.2 });
    socket.receive({ type: 'order_status_changed', order_id: 7, status_code: 'in_transit' });

    expect(onEvent).toHaveBeenCalledTimes(2);
    expect(onEvent.mock.calls[0][0]).toMatchObject({ type: 'location_update', lat: 41.3 });
    channel.stop();
  });

  it('polls REST only while disconnected', async () => {
    const onPoll = vi.fn();
    const onConnectionChange = vi.fn();
    const channel = openOrderTrackingChannel({
      orderId: 3,
      onEvent: vi.fn(),
      onPoll,
      onConnectionChange,
      pollIntervalMs: 5_000,
    });
    await flush();
    FakeSocket.instances[0].open();
    expect(onConnectionChange).toHaveBeenLastCalledWith(true);
    onPoll.mockClear();

    await vi.advanceTimersByTimeAsync(5_000);
    expect(onPoll).not.toHaveBeenCalled();

    FakeSocket.instances[0].close();
    expect(onConnectionChange).toHaveBeenLastCalledWith(false);
    expect(onPoll).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(FakeSocket.instances).toHaveLength(2);
    channel.stop();
  });

  it('sends ping heartbeat and closes if pong times out', async () => {
    const channel = openOrderTrackingChannel({
      orderId: 9,
      onEvent: vi.fn(),
      onPoll: vi.fn(),
    });
    await flush();
    const socket = FakeSocket.instances[0];
    socket.open();

    await vi.advanceTimersByTimeAsync(20_000);
    expect(socket.sent.some((s) => JSON.parse(s).type === 'ping')).toBe(true);

    const closeSpy = vi.spyOn(socket, 'close');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(closeSpy).toHaveBeenCalled();
    channel.stop();
  });

  it('drops the socket while hidden and reconnects on visible', async () => {
    const onConnectionChange = vi.fn();
    let visibility: DocumentVisibilityState = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);

    const channel = openOrderTrackingChannel({
      orderId: 4,
      onEvent: vi.fn(),
      onPoll: vi.fn(),
      onConnectionChange,
    });
    await flush();
    FakeSocket.instances[0].open();
    expect(onConnectionChange).toHaveBeenLastCalledWith(true);
    const socketsAfterOpen = FakeSocket.instances.length;

    visibility = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    expect(onConnectionChange).toHaveBeenLastCalledWith(false);
    expect(channel.isConnected()).toBe(false);

    visibility = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    await flush();
    expect(FakeSocket.instances.length).toBeGreaterThan(socketsAfterOpen);
    FakeSocket.instances[FakeSocket.instances.length - 1].open();
    expect(onConnectionChange).toHaveBeenLastCalledWith(true);
    channel.stop();
  });
});
