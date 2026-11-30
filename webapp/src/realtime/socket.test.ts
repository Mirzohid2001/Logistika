import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api/client', () => ({
  api: vi.fn(async () => ({ ticket: 'T1', expires_in: 60 })),
}));

import { chatSocketUrl, onChatActivity, openChatChannel } from './socket';

/** Minimal controllable WebSocket double. */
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

describe('chat socket', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeSocket.instances = [];
    vi.stubGlobal('WebSocket', FakeSocket);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('connects to the same-origin path mobile uses, with the ticket', () => {
    expect(chatSocketUrl(5, 'a b')).toBe(`ws://${window.location.host}/ws/chat/5/?ticket=a%20b`);
  });

  it('delivers events once, de-duplicates messages and notifies badges', async () => {
    const onEvent = vi.fn();
    const activity = vi.fn();
    const off = onChatActivity(activity);
    const channel = openChatChannel({ chatId: 1, onEvent, onPoll: vi.fn() });
    await flush();
    const socket = FakeSocket.instances[0];
    socket.open();

    const message = { type: 'new_message', message: { id: 10, text: 'hi' } };
    socket.receive(message);
    socket.receive(message);
    socket.receive({ type: 'typing', user_id: 2, user_name: 'B', is_typing: true });
    socket.receive({ type: 'unknown' });

    expect(onEvent).toHaveBeenCalledTimes(2);
    expect(activity).toHaveBeenCalledTimes(1);
    off();
    channel.stop();
  });

  it('polls by REST only while disconnected and reconnects with backoff', async () => {
    const onPoll = vi.fn();
    const onConnectionChange = vi.fn();
    const channel = openChatChannel({ chatId: 1, onEvent: vi.fn(), onPoll, onConnectionChange, pollIntervalMs: 5000 });
    await flush();
    FakeSocket.instances[0].open();
    expect(onConnectionChange).toHaveBeenLastCalledWith(true);
    onPoll.mockClear();

    // Connected: the interval poll is skipped.
    await vi.advanceTimersByTimeAsync(5000);
    expect(onPoll).not.toHaveBeenCalled();

    // Drop: one catch-up poll, then a reconnect after 1 s.
    FakeSocket.instances[0].close();
    expect(onConnectionChange).toHaveBeenLastCalledWith(false);
    expect(onPoll).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(FakeSocket.instances).toHaveLength(2);
    channel.stop();
  });

  it('sends typing and read receipts in the mobile message format', async () => {
    const channel = openChatChannel({ chatId: 1, onEvent: vi.fn(), onPoll: vi.fn() });
    await flush();
    const socket = FakeSocket.instances[0];
    socket.open();
    channel.sendTyping(true);
    channel.sendReadReceipt(42);
    const sent = socket.sent.map((s) => JSON.parse(s));
    expect(sent).toContainEqual(expect.objectContaining({ type: 'typing', is_typing: true }));
    expect(sent).toContainEqual(expect.objectContaining({ type: 'read_receipt', message_id: 42 }));
    channel.stop();
  });
});
