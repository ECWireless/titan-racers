import { expect, test } from "@playwright/test";

import {
  ROOM_CLOSE,
  ROOM_PROTOCOL,
  ROOM_RESEND_BATCH,
  type RoomServerMessage,
} from "../src/game/room/room-protocol";
import {
  applyRoomEvent,
  createRoomState,
  roomSnapshot,
  type RoomState,
} from "../src/game/room/room-rules";
import type { RoomToken } from "../src/game/room/room-signing";
import {
  kartAt,
  straightRoomCourse,
  TEST_KART_CONTACT,
} from "./support/room-course";

// The page's room connection, in Node: a fake WebSocket and token route
// stand in for the browser's, so a drop and a reconnect can be timed.

class FakeSocket extends EventTarget {
  static readonly OPEN = 1;
  static sockets: FakeSocket[] = [];
  readyState = 0;
  readonly sent: Array<{ type: string } & Record<string, unknown>> = [];
  closedWith: number | null = null;

  constructor(readonly url: string) {
    super();
    FakeSocket.sockets.push(this);
  }

  send(data: string) {
    this.sent.push(JSON.parse(data));
  }

  close(code = 1005) {
    this.readyState = 3;
    this.closedWith = code;
  }

  open() {
    this.readyState = FakeSocket.OPEN;
    this.dispatchEvent(new Event("open"));
  }

  receive(message: RoomServerMessage) {
    this.dispatchEvent(
      Object.assign(new Event("message"), { data: JSON.stringify(message) }),
    );
  }

  /** The network drops: the page hears an abnormal close. */
  drop() {
    this.readyState = 3;
    this.dispatchEvent(Object.assign(new Event("close"), { code: 1006 }));
  }
}

const globals = globalThis as Record<string, unknown>;
const STUBBED = ["window", "document", "WebSocket", "fetch"];
const saved = new Map(
  STUBBED.filter((key) => key in globals).map((key) => [key, globals[key]]),
);
/** Each spec's connections, closed after it so no timer outlives it. */
const opened: Array<{ close(): void }> = [];

test.beforeEach(() => {
  FakeSocket.sockets = [];
  globals.window = Object.assign(new EventTarget(), {
    location: { search: "" },
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    setInterval: globalThis.setInterval.bind(globalThis),
    clearInterval: globalThis.clearInterval.bind(globalThis),
  });
  globals.document = Object.assign(new EventTarget(), {
    visibilityState: "visible",
  });
  globals.WebSocket = FakeSocket;
  globals.fetch = async () => ({
    ok: true,
    json: async () => ({ token: "signed" }),
  });
});

test.afterEach(() => {
  for (const connection of opened.splice(0)) connection.close();
  for (const key of STUBBED) {
    if (saved.has(key)) globals[key] = saved.get(key);
    else delete globals[key];
  }
});

const RACE = "00000000-0000-4000-8000-000000000001";

function token(key: string): RoomToken {
  return {
    version: 1,
    protocol: ROOM_PROTOCOL,
    room: "abcde",
    join: "link",
    expiresAt: 1,
    courseId: "falls-view-park",
    courseRevision: 1,
    course: straightRoomCourse(1, [2]),
    physicsVersion: "support-heave-v1",
    karts: [{ id: "kestrel", revision: 1, contact: TEST_KART_CONTACT }],
    player: { key: key.padEnd(43, "x"), username: null, signedIn: false },
  };
}

/** A two-player room's snapshot: loading its race, or racing it. */
function snapshot(racing: boolean) {
  let state: RoomState = createRoomState(token("a"));
  const events = [
    { type: "join", now: 1, token: token("a") },
    { type: "join", now: 1, token: token("b") },
    { type: "choose_kart", now: 1, playerId: "p1", kartId: "kestrel" },
    { type: "choose_kart", now: 1, playerId: "p2", kartId: "kestrel" },
    { type: "start", now: 2, playerId: "p1", raceId: RACE },
    ...(racing
      ? ([
          { type: "loaded", now: 3, playerId: "p1", raceId: RACE },
          { type: "loaded", now: 3, playerId: "p2", raceId: RACE },
        ] as const)
      : []),
  ] as const;
  for (const event of events) state = applyRoomEvent(state, event).state;
  return roomSnapshot(state);
}

const settle = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** Opens a connection and its first socket, welcomed as p1. */
async function connected(racing: boolean) {
  const { RoomConnection } = await import("../src/game/room/room-connection");
  const connection = new RoomConnection("abcde", "ws://rooms.test");
  opened.push(connection);
  await connection.open();
  const [socket] = FakeSocket.sockets;
  socket.open();
  socket.receive({ type: "welcome", you: "p1", resume: null });
  socket.receive(snapshot(racing));
  return connection;
}

/** Drops the live socket and waits for the page's reconnect. */
async function reconnect() {
  const before = FakeSocket.sockets.length;
  FakeSocket.sockets.at(-1)!.drop();
  for (let waited = 0; FakeSocket.sockets.length === before; waited += 50) {
    if (waited > 2_000) throw new Error("No reconnect.");
    await settle(50);
  }
  const socket = FakeSocket.sockets.at(-1)!;
  socket.open();
  return socket;
}

test.describe("the page's room connection", () => {
  test("says again that it loaded, after a reconnect", async () => {
    const connection = await connected(false);
    // Sent as the connection drops: it may never arrive.
    connection.send({ type: "loaded", raceId: RACE });
    expect(connection.getView().status).toBe("open");
    const socket = await reconnect();
    expect(connection.getView().status).toBe("reconnecting");
    socket.receive({ type: "welcome", you: "p1", resume: null });
    expect(socket.sent).toContainEqual({ type: "loaded", raceId: RACE });
    expect(connection.getView().status).toBe("open");
    connection.close();
  });

  test("resends the states the room missed, then sends live ones", async () => {
    const connection = await connected(true);
    const state = (t: number) => ({ type: "state" as const, ...kartAt(t, 0) });
    for (let t = 1; t <= 5; t += 1) connection.send(state(t));
    const first = FakeSocket.sockets[0];
    expect(first.sent.filter(({ type }) => type === "state")).toHaveLength(5);

    first.drop();
    // Driving on while away; the room last accepted t = 3.
    for (let t = 6; t <= 30; t += 1) connection.send(state(t));
    const socket = await reconnect();
    // Before the room says what it missed, live states wait.
    connection.send(state(31));
    expect(socket.sent.filter(({ type }) => type.startsWith("state"))).toEqual(
      [],
    );
    socket.receive({ type: "welcome", you: "p1", resume: 3 });
    const batches = socket.sent.filter(({ type }) => type === "states");
    expect(batches.map(({ states }) => (states as Array<{ t: number }>).length))
      .toEqual([ROOM_RESEND_BATCH, 31 - 3 - ROOM_RESEND_BATCH]);
    expect(
      batches.flatMap(({ states }) =>
        (states as Array<{ t: number }>).map(({ t }) => t),
      ),
    ).toEqual(Array.from({ length: 28 }, (_, index) => index + 4));
    connection.send(state(32));
    expect(socket.sent.at(-1)).toMatchObject({ type: "state", t: 32 });
    connection.close();
  });

  test("resends a door claim the room may have missed among its states, in order", async () => {
    const connection = await connected(true);
    const state = (t: number) => ({ type: "state" as const, ...kartAt(t, 0) });
    const claim = (t: number) =>
      ({ type: "open", door: "side-door", t, w: 2.5 }) as const;
    for (let t = 1; t <= 3; t += 1) connection.send(state(t));
    // Sent before the room's last accepted state, so it arrived.
    connection.send(claim(2));
    FakeSocket.sockets[0].drop();
    for (let t = 4; t <= 6; t += 1) connection.send(state(t));
    connection.send(claim(5));
    const socket = await reconnect();
    // Like states, a claim waits for the room to say what it missed.
    expect(socket.sent.filter(({ type }) => type === "open")).toEqual([]);
    socket.receive({ type: "welcome", you: "p1", resume: 3 });
    const sent = socket.sent.flatMap((message) =>
      message.type === "states"
        ? (message.states as Array<{ t: number }>).map(({ t }) => `state ${t}`)
        : message.type === "open"
          ? [`open ${message.t}`]
          : [],
    );
    expect(sent).toEqual(["state 4", "state 5", "open 5", "state 6"]);
    connection.close();
  });

  test("freezing holds its seat, and resuming reconnects once", async () => {
    const connection = await connected(true);
    const [first] = FakeSocket.sockets;
    // Frozen: the page closes without leaving, so the room holds its seat.
    document.dispatchEvent(new Event("freeze"));
    expect(first.closedWith).toBe(4100);
    expect(connection.getView().status).toBe("reconnecting");
    // Resumed while its token is still on the way, twice: one attempt.
    const answers: Array<() => void> = [];
    globals.fetch = () =>
      new Promise((resolve) => {
        answers.push(() =>
          resolve({ ok: true, json: async () => ({ token: "signed" }) }),
        );
      });
    document.dispatchEvent(new Event("resume"));
    document.dispatchEvent(new Event("resume"));
    await settle(1_200);
    for (const answer of answers) answer();
    await settle(50);
    expect(FakeSocket.sockets).toHaveLength(2);
    connection.close();
  });

  test("leaves the room when the page goes, but not when it is kept", async () => {
    const connection = await connected(false);
    const [socket] = FakeSocket.sockets;
    const hide = (persisted: boolean) =>
      (window as unknown as EventTarget).dispatchEvent(
        Object.assign(new Event("pagehide"), { persisted }),
      );
    hide(true);
    expect(socket.closedWith).toBeNull();
    // A reload or a closed tab: closing with 1000 frees the seat at once.
    hide(false);
    expect(socket.closedWith).toBe(1000);
    expect(connection.getView().status).toBe("open");
  });

  test("asks for its protocol, and says to refresh when the game has updated", async () => {
    const requests: string[] = [];
    globals.fetch = async (_url: string, init: { body: string }) => {
      requests.push(init.body);
      return { ok: false, status: 409, json: async () => ({}) };
    };
    const { RoomConnection } = await import("../src/game/room/room-connection");
    const connection = new RoomConnection("abcde", "ws://rooms.test");
    opened.push(connection);
    await connection.open();
    expect(JSON.parse(requests[0])).toMatchObject({ protocol: ROOM_PROTOCOL });
    expect(FakeSocket.sockets).toHaveLength(0);
    expect(connection.getView()).toMatchObject({
      status: "closed",
      closedReason: "The game has updated. Refresh to join this room.",
    });
  });

  test("joins as it was asked once, then comes back by its link", async () => {
    const joins: string[] = [];
    globals.fetch = async (_url: string, init: { body: string }) => {
      joins.push(JSON.parse(init.body).join);
      return { ok: true, json: async () => ({ token: "signed" }) };
    };
    const { RoomConnection } = await import("../src/game/room/room-connection");
    const refusedWith = async (join: "new" | "code", code: number) => {
      const connection = new RoomConnection("abcde", "ws://rooms.test", join);
      opened.push(connection);
      await connection.open();
      const socket = FakeSocket.sockets.at(-1)!;
      socket.dispatchEvent(Object.assign(new Event("close"), { code }));
      return connection.getView();
    };
    // A new room's code in use: the page picks another, and says nothing.
    expect(await refusedWith("new", ROOM_CLOSE.taken)).toMatchObject({
      status: "closed",
      closedReason: null,
      taken: true,
    });
    expect(await refusedWith("code", ROOM_CLOSE.empty)).toMatchObject({
      status: "closed",
      closedReason: "No one's in that room. Check the code and try again.",
      taken: false,
    });
    expect(FakeSocket.sockets).toHaveLength(2);

    const connection = new RoomConnection("abcde", "ws://rooms.test", "new");
    opened.push(connection);
    await connection.open();
    FakeSocket.sockets.at(-1)!.open();
    FakeSocket.sockets.at(-1)!.receive({ type: "welcome", you: "p1", resume: null });
    const socket = await reconnect();
    expect(joins).toEqual(["new", "code", "new", "link"]);
    // Too many joins from its network: once in, it keeps trying.
    socket.dispatchEvent(
      Object.assign(new Event("close"), { code: ROOM_CLOSE.busy }),
    );
    expect(connection.getView().status).toBe("reconnecting");
  });

  test("judges from its pings whether it can answer a contact in time", async () => {
    const connection = await connected(true);
    const [socket] = FakeSocket.sockets;
    // Its first ping goes as the socket opens.
    await settle(20);
    // A pong for a ping sent `ago` ms before now.
    const pong = (ago: number) =>
      socket.receive({
        type: "pong",
        t: performance.now() - ago,
        serverAt: Date.now(),
      });
    // Not judged until a pong comes back.
    expect(connection.outOfTouch()).toBe(true);
    pong(60);
    expect(connection.outOfTouch()).toBe(false);
    // Half a round trip beyond the lateness a contact allows...
    pong(600);
    expect(connection.outOfTouch()).toBe(true);
    // ...and back only once quick again, not at the edge.
    pong(400);
    expect(connection.outOfTouch()).toBe(true);
    pong(200);
    expect(connection.outOfTouch()).toBe(false);
    pong(400);
    expect(connection.outOfTouch()).toBe(false);
    // A ping still unanswered counts as it waits.
    const last = socket.sent.filter(({ type }) => type === "ping").at(-1)!;
    expect(connection.outOfTouch((last.t as number) + 600)).toBe(true);
    // Away from the room, it's out of touch.
    socket.drop();
    expect(connection.outOfTouch()).toBe(true);
  });

  test("keeps the room's contact records for the race until taken", async () => {
    const connection = await connected(true);
    const [socket] = FakeSocket.sockets;
    const record = {
      type: "contact" as const,
      id: 1,
      t: 1_000_000,
      with: "p2",
      n: [1, 0, 0] as [number, number, number],
      p: [0, 0.5, 0] as [number, number, number],
      c: 2,
      j: [-1, 0, 0] as [number, number, number],
      k: [0, 0, 0] as [number, number, number],
    };
    socket.receive(record);
    expect(connection.takeContacts()).toEqual([record]);
    expect(connection.takeContacts()).toEqual([]);
    // Back to the lobby, any not yet taken are dropped.
    socket.receive({ ...record, id: 2 });
    let lobby = createRoomState(token("a"));
    for (const key of ["a", "b"]) {
      lobby = applyRoomEvent(lobby, { type: "join", now: 1, token: token(key) })
        .state;
    }
    socket.receive(roomSnapshot(lobby));
    expect(connection.takeContacts()).toEqual([]);
  });

  test("keeps loose things off its backlog, and books the room's and rivals' for the race", async () => {
    const connection = await connected(true);
    const [socket] = FakeSocket.sockets;
    const cup = {
      i: 0,
      n: 1,
      p: [0, 0.05, 0] as [number, number, number],
      q: [0, 0, 0, 1] as [number, number, number, number],
      v: [1, 0, 0] as [number, number, number],
      w: [0, 0, 0] as [number, number, number],
    };
    // A live state goes with its things; resent, it goes without.
    connection.send({ type: "state", ...kartAt(1, 0), things: [cup] });
    expect(socket.sent.at(-1)).toMatchObject({ type: "state", things: [cup] });
    socket.drop();
    const back = await reconnect();
    back.receive({ type: "welcome", you: "p1", resume: 0 });
    const [batch] = back.sent.filter(({ type }) => type === "states");
    expect((batch!.states as object[])[0]).not.toHaveProperty("things");
    // Back in its race, it lists no things until the room's whole list has
    // put its own right.
    connection.send({ type: "state", ...kartAt(2, 0), things: [cup] });
    expect(back.sent.at(-1)).toMatchObject({ type: "state" });
    expect(back.sent.at(-1)).not.toHaveProperty("things");
    back.receive({ type: "things", whole: true, things: [] });
    connection.send({ type: "state", ...kartAt(3, 0), things: [cup] });
    expect(back.sent.at(-1)).toMatchObject({ type: "state", things: [cup] });

    // A rival's relayed things, and the room's records, reach the book.
    back.receive({ type: "state", from: "p2", ...kartAt(2, 0), things: [cup] });
    expect(connection.things.get(0)).toMatchObject({ role: "theirs", by: "p2", n: 1 });
    back.receive({
      type: "things",
      things: [{ ...cup, i: 1, n: 3, by: "p1", t: 2 }],
    });
    expect(connection.things.get(1)).toMatchObject({ role: "mine", n: 3 });

    // A new race starts with a clean book.
    let lobby = createRoomState(token("a"));
    for (const key of ["a", "b"]) {
      lobby = applyRoomEvent(lobby, { type: "join", now: 1, token: token(key) })
        .state;
    }
    back.receive(roomSnapshot(lobby));
    expect([...connection.things.all().keys()]).toEqual([]);
  });
});
