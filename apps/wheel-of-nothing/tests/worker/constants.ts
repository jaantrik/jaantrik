// Shared by vitest.config.ts (Node) and the room tests (workerd).

/** Origin the room tests send; the only one the test Worker accepts. */
export const TEST_ORIGIN = "https://test.wheel-of-nothing.example";

/** The Turnstile token the fake siteverify accepts; anything else fails. */
export const GOOD_TURNSTILE_TOKEN = "XXXX.DUMMY.TOKEN.XXXX";
