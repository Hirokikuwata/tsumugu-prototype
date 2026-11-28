import { describe, expect, it } from "vitest";
import { MOUTH_OPEN_THRESHOLD, createMouthSignal, volumeFromSamples } from "./mouth-signal";

describe("volumeFromSamples", () => {
  it("is zero for silence and grows with the amplitude", () => {
    expect(volumeFromSamples(new Uint8Array(512).fill(128))).toBe(0);
    expect(volumeFromSamples(new Uint8Array(0))).toBe(0);
    const quiet = volumeFromSamples(Uint8Array.from({ length: 512 }, (_, i) => (i % 2 ? 132 : 124)));
    const loud = volumeFromSamples(Uint8Array.from({ length: 512 }, (_, i) => (i % 2 ? 200 : 56)));
    expect(quiet).toBeGreaterThan(0);
    expect(loud).toBeGreaterThan(quiet);
    expect(loud).toBeLessThanOrEqual(1);
  });
});

describe("createMouthSignal", () => {
  it("notifies only when the mouth opens or closes", () => {
    const signal = createMouthSignal();
    let notified = 0;
    const unsubscribe = signal.subscribe(() => notified++);

    // 60 frames of voice that stays loud: one notification, not 60.
    for (let i = 0; i < 60; i++) signal.set(0.4 + (i % 5) * 0.1);
    expect(signal.get()).toBe(1);
    expect(notified).toBe(1);

    signal.set(MOUTH_OPEN_THRESHOLD);
    expect(signal.get()).toBe(0);
    signal.set(0);
    expect(notified).toBe(2);

    unsubscribe();
    signal.set(1);
    expect(notified).toBe(2);
  });
});
