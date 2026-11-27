import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

export const youtubeScopes = ["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube.readonly"];
export const rememberedConnectionMaxAge = 180 * 24 * 60 * 60;
export const authorizationMaxAge = 10 * 60;
const base64url = (bytes: Buffer) => bytes.toString("base64url");

export type RecordingOAuthConfig = { origin: string; clientId: string; clientSecret: string; key: Buffer };
export type OAuthState = { userId: string; state: string; verifier: string; expiresAt: number; returnPath: string };
export type RememberedYoutube = { userId: string; clientId: string; channelId: string; channelTitle: string; refreshToken: string; expiresAt: number };
type Purpose = "authorize" | "connection";

export function readRecordingOAuthConfig(): RecordingOAuthConfig | null {
  const origin = process.env.RECORDING_YOUTUBE_ORIGIN || "https://buxiban-dinner-6y9x.vercel.app";
  const clientId = process.env.RECORDING_YOUTUBE_CLIENT_ID || "";
  const clientSecret = process.env.RECORDING_YOUTUBE_CLIENT_SECRET || "";
  const key = Buffer.from(process.env.RECORDING_YOUTUBE_COOKIE_KEY || "", "base64url");
  if (!/^[0-9]+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId) || !clientSecret || key.length !== 32) return null;
  try {
    const url = new URL(origin);
    if (url.origin !== origin || url.username || url.password || !(url.protocol === "https:" || (url.protocol === "http:" && url.hostname === "localhost"))) return null;
  } catch { return null; }
  return { origin, clientId, clientSecret, key };
}

export const oauthCookieName = (config: RecordingOAuthConfig, purpose: Purpose) => `${config.origin.startsWith("https:") ? "__Host-" : ""}recording-yt-${purpose}`;
export const oauthCookieOptions = (config: RecordingOAuthConfig, maxAge: number) => ({
  httpOnly: true, sameSite: "lax" as const, secure: config.origin.startsWith("https:"), path: "/", maxAge,
});

export function sealRecordingOAuth<T extends OAuthState | RememberedYoutube>(data: T, key: Buffer, purpose: Purpose) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(`funwa-recording-oauth:v1:${purpose}`));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(data), "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map(base64url).join(".");
}

export function openRecordingOAuth<T extends OAuthState | RememberedYoutube>(value: string | undefined, key: Buffer, purpose: Purpose): T | null {
  if (!value || value.length > 4000 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(value)) return null;
  try {
    const [iv, tag, encrypted] = value.split(".").map((part) => Buffer.from(part, "base64url"));
    if (iv.length !== 12 || tag.length !== 16) return null;
    const cipher = createDecipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(Buffer.from(`funwa-recording-oauth:v1:${purpose}`));
    cipher.setAuthTag(tag);
    const data = JSON.parse(Buffer.concat([cipher.update(encrypted), cipher.final()]).toString("utf8")) as T;
    return Number.isFinite(data.expiresAt) && data.expiresAt > Date.now() ? data : null;
  } catch { return null; }
}

export function startRecordingOAuth(config: RecordingOAuthConfig, userId: string, fromAdmin: boolean) {
  const state: OAuthState = { userId, state: base64url(randomBytes(32)), verifier: base64url(randomBytes(32)),
    expiresAt: Date.now() + authorizationMaxAge * 1000, returnPath: fromAdmin ? "/admin?tab=courseRecordings" : "/admin/course-recordings" };
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({ client_id: config.clientId, redirect_uri: recordingCallbackUrl(config), response_type: "code",
    scope: youtubeScopes.join(" "), access_type: "offline", prompt: "consent select_account", state: state.state,
    code_challenge: base64url(createHash("sha256").update(state.verifier).digest()), code_challenge_method: "S256" }).toString();
  return { url: url.toString(), state };
}

export const recordingCallbackUrl = (config: RecordingOAuthConfig) => `${config.origin}/api/recording-youtube/callback`;

export class RecordingOAuthError extends Error {
  constructor(readonly reason: "revoked" | "unavailable" | "scopes" | "channel" | "no_refresh") { super(reason); }
}

export async function requestGoogleRecordingToken(config: RecordingOAuthConfig, grant: { code: string; verifier: string } | { refreshToken: string }) {
  const grantFields: Record<string, string> = "code" in grant
    ? { grant_type: "authorization_code", code: grant.code, code_verifier: grant.verifier, redirect_uri: recordingCallbackUrl(config) }
    : { grant_type: "refresh_token", refresh_token: grant.refreshToken };
  const response = await fetch("https://oauth2.googleapis.com/token", { method: "POST", cache: "no-store", signal: AbortSignal.timeout(15000),
    body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, ...grantFields }) });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new RecordingOAuthError(body?.error === "invalid_grant" ? "revoked" : "unavailable");
  const { access_token, expires_in, refresh_token, scope, refresh_token_expires_in } = body || {};
  const granted = new Set(typeof scope === "string" ? scope.split(/\s+/).filter(Boolean) : []);
  if ((scope || "code" in grant) && (granted.size !== youtubeScopes.length || !youtubeScopes.every((item) => granted.has(item)))) {
    throw new RecordingOAuthError("scopes");
  }
  if (typeof access_token !== "string" || !access_token || !Number.isFinite(expires_in) || expires_in <= 0) throw new RecordingOAuthError("unavailable");
  if ("code" in grant && (typeof refresh_token !== "string" || !refresh_token)) throw new RecordingOAuthError("no_refresh");
  return { accessToken: access_token as string, expiresAt: Date.now() + expires_in * 1000,
    refreshToken: typeof refresh_token === "string" ? refresh_token : undefined,
    refreshMaxAge: Number.isFinite(refresh_token_expires_in) && refresh_token_expires_in >= 1 ? Math.min(rememberedConnectionMaxAge, Math.floor(refresh_token_expires_in)) : rememberedConnectionMaxAge };
}

export async function readGoogleRecordingChannel(accessToken: string) {
  const response = await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", { headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store", signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new RecordingOAuthError("unavailable");
  const { items } = await response.json();
  const channel = Array.isArray(items) && items.length === 1 ? items[0] : null;
  if (!channel || typeof channel.id !== "string" || !channel.id) throw new RecordingOAuthError("channel");
  return { channelId: channel.id, channelTitle: typeof channel.snippet?.title === "string" ? channel.snippet.title.slice(0, 120) : "YouTube" };
}
