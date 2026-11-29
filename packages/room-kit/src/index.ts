// Generic pieces for realtime party-game rooms on Cloudflare Workers and Durable Objects.
// No game rules live here.

export { AlarmScheduler, earliest, needsEarlierAlarm, type AlarmStorage } from "./alarm.ts";
export {
  claimRoomCode,
  generateRoomCode,
  RoomCodeExhaustedError,
  type RoomCodeFormat,
} from "./codes.ts";
export { isAllowedOrigin, parseOriginList } from "./origin.ts";
export {
  allowByBinding,
  SocketRateLimiter,
  TokenBucket,
  WindowLimiter,
  type RateLimitBinding,
} from "./rate-limit.ts";
export {
  attachmentAccessor,
  MAX_ATTACHMENT_BYTES,
  textFrame,
  type AttachableSocket,
  type AttachmentAccessor,
} from "./sockets.ts";
export {
  generateId,
  generateToken,
  hashToken,
  secureRandom,
  timingSafeEqual,
  TOKEN_BYTES,
  verifyToken,
} from "./tokens.ts";
export {
  TURNSTILE_VERIFY_URL,
  verifyTurnstile,
  type TurnstileOptions,
  type TurnstileResult,
} from "./turnstile.ts";
