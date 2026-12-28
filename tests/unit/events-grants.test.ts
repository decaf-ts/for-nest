import { jest } from "@jest/globals";
import { it } from "@decaf-ts/for-testing";
import { ObserverSubscriptionRegistry } from "../../src/events-module/ObserverSubscriptionRegistry";
import { normalizeStreamPath } from "../../src/events-module/utils";

describe("ObserverSubscriptionRegistry — WebSocket admission grants (DECAF-895)", () => {
  let registry: ObserverSubscriptionRegistry;

  beforeEach(() => {
    registry = new ObserverSubscriptionRegistry();
  });

  afterEach(() => jest.useRealTimers());

  it("issues a base64url grant bound to fingerprint, route, origin and topics", () => {
    const grant = registry.issueGrant(
      "user:alice:tab-1",
      "/events",
      "http://127.0.0.1",
      ["ProcessStep.*"]
    );
    expect(grant.grant).toMatch(/^[A-Za-z0-9_-]{32,}$/);
    expect(grant.fingerprint).toBe("user:alice:tab-1");
    expect(grant.route).toBe("/events");
    expect(grant.origin).toBe("http://127.0.0.1");
    expect(grant.topics).toEqual(["ProcessStep.*"]);
  });

  it("consumes a grant exactly once when route and origin match", () => {
    const issued = registry.issueGrant("cid:tab", "/events", "http://a", [
      "Fake.*",
    ]);
    const consumed = registry.consumeGrant(issued.grant, {
      route: "/events",
      origin: "http://a",
    });
    expect(consumed?.fingerprint).toBe("cid:tab");
    expect(consumed?.topics).toEqual(["Fake.*"]);
    expect(
      registry.consumeGrant(issued.grant, { route: "/events", origin: "http://a" })
    ).toBeUndefined();
  });

  it("rejects a grant presented on another route or origin", () => {
    const routeMismatch = registry.issueGrant("cid:a", "/events", "http://a", []);
    expect(
      registry.consumeGrant(routeMismatch.grant, {
        route: "/other",
        origin: "http://a",
      })
    ).toBeUndefined();

    const originMismatch = registry.issueGrant("cid:b", "/events", "http://a", []);
    expect(
      registry.consumeGrant(originMismatch.grant, {
        route: "/events",
        origin: "http://b",
      })
    ).toBeUndefined();
  });

  it("rejects an expired grant", () => {
    jest.useFakeTimers({ now: new Date("2026-01-01T00:00:00Z") });
    const issued = registry.issueGrant("cid:expired", "/events", undefined, []);
    jest.setSystemTime(new Date("2026-01-01T00:00:31Z"));
    expect(
      registry.consumeGrant(issued.grant, { route: "/events" })
    ).toBeUndefined();
  });

  it("a newer issue invalidates the previous pending grant of the fingerprint", () => {
    const first = registry.issueGrant("cid:tab", "/events", undefined, []);
    const second = registry.issueGrant("cid:tab", "/events", undefined, []);
    expect(
      registry.consumeGrant(first.grant, { route: "/events" })
    ).toBeUndefined();
    expect(
      registry.consumeGrant(second.grant, { route: "/events" })?.fingerprint
    ).toBe("cid:tab");
  });

  it("updates the topics reserved by a pending grant on topic changes", () => {
    const issued = registry.issueGrant("cid:tab", "/events", undefined, [
      "ProcessStep.*",
    ]);
    registry.updateGrantTopics("cid:tab", ["Fake.*", "ProcessStep.create.*"]);
    expect(
      registry.consumeGrant(issued.grant, { route: "/events" })?.topics
    ).toEqual(["Fake.*", "ProcessStep.create.*"]);
  });

  it("revokes a pending grant without affecting a stream's subscription record", () => {
    registry.upsert("cid:tab", ["ProcessStep.*"]);
    const issued = registry.issueGrant("cid:tab", "/events", undefined, [
      "ProcessStep.*",
    ]);
    expect(registry.revokeGrants("cid:tab")).toBe(true);
    expect(
      registry.consumeGrant(issued.grant, { route: "/events" })
    ).toBeUndefined();
    expect(registry.topicsFor("cid:tab")).toEqual(["ProcessStep.*"]);
  });

  it("refuses to issue a grant without a fingerprint", () => {
    expect(() => registry.issueGrant("", "/events")).toThrow();
  });

  it("normalizes mount paths consistently", () => {
    expect(normalizeStreamPath("events")).toBe("/events");
    expect(normalizeStreamPath("/events/")).toBe("/events");
    expect(normalizeStreamPath("/")).toBe("/");
  });
});
