import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, readOutbox } from "../src/store/localdb.js";
import { flushOutbox, getDeviceToken, pairDevice, pullOnce } from "../src/store/sync.js";

beforeEach(() => {
  localStorage.clear();
});

function jsonResponse(body: unknown, ok = true): Response {
  return { ok, json: async () => body } as Response;
}

describe("pairDevice", () => {
  it("exchanges a code for a token and stores it", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ deviceId: "d1", token: "secret-token" })),
    );
    await pairDevice("the-code", "Test Mac");
    expect(await getDeviceToken()).toBe("secret-token");
  });
});

describe("flushOutbox", () => {
  it("does nothing when there is no device token yet", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await db.doc("sync-flush-no-token/t1").set({ text: "a" });
    await flushOutbox();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("pushes queued ops and clears them from the outbox on success", async () => {
    localStorage.setItem("moonshine-device-token", "tok");
    await db.doc("sync-flush-ok/t1").set({ text: "a" });
    const fetchMock = vi.fn(async () => jsonResponse({ accepted: [{ collection: "sync-flush-ok", id: "t1" }], rejected: [], seq: 5 }));
    vi.stubGlobal("fetch", fetchMock);

    await flushOutbox();

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/sync"),
      expect.objectContaining({ method: "POST", headers: expect.objectContaining({}) }),
    );
    expect((await readOutbox()).find((o) => o.collection === "sync-flush-ok")).toBeUndefined();
  });

  it("applies the server's winning doc when a push is rejected (LWW loss)", async () => {
    localStorage.setItem("moonshine-device-token", "tok");
    const ref = db.doc("sync-flush-rejected/t1");
    await ref.set({ text: "my stale write" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          accepted: [],
          rejected: [{ collection: "sync-flush-rejected", id: "t1", data: { text: "winner" }, updatedAt: 999, deleted: false, seq: 9 }],
          seq: 9,
        }),
      ),
    );

    await flushOutbox();

    expect((await ref.get()).data()).toEqual({ text: "winner" });
  });
});

describe("pullOnce", () => {
  it("applies pulled docs and advances the stored seq", async () => {
    localStorage.setItem("moonshine-device-token", "tok");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          docs: [{ collection: "sync-pull-basic", id: "p1", data: { text: "from server" }, updatedAt: 100, deleted: false, seq: 1 }],
          seq: 1,
          more: false,
        }),
      ),
    );

    await pullOnce();

    expect((await db.doc("sync-pull-basic/p1").get()).data()).toEqual({ text: "from server" });
    expect(localStorage.getItem("moonshine-sync-seq")).toBe("1");
  });

  it("keeps a newer local (unsynced) write instead of an older pulled doc", async () => {
    localStorage.setItem("moonshine-device-token", "tok");
    const ref = db.doc("sync-pull-keep-local/p1");
    // a pending outbox op newer than the server's doc
    await ref.set({ text: "my newer edit" });
    const pendingUpdatedAt = (await readOutbox()).find((o) => o.collection === "sync-pull-keep-local")!.updatedAt;

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          docs: [
            {
              collection: "sync-pull-keep-local",
              id: "p1",
              data: { text: "older server copy" },
              updatedAt: pendingUpdatedAt - 1000,
              deleted: false,
              seq: 1,
            },
          ],
          seq: 1,
          more: false,
        }),
      ),
    );

    await pullOnce();

    expect((await ref.get()).data()).toEqual({ text: "my newer edit" });
  });
});
