import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { authorizationMaxAge, oauthCookieName, oauthCookieOptions, openRecordingOAuth, readRecordingOAuthConfig,
  RecordingOAuthError, requestGoogleRecordingToken, sealRecordingOAuth, startRecordingOAuth, type RememberedYoutube } from "@/lib/recordingYoutubeOAuth";

const json = (data: object, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

async function authenticatedUserId(request: NextRequest) {
  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1];
  if (!token) return null;
  const { data, error } = await supabase.auth.getUser(token);
  return error ? null : data.user?.id ?? null;
}

export async function GET(request: NextRequest) {
  const config = readRecordingOAuthConfig();
  if (!config || request.nextUrl.origin !== config.origin) return json({ configured: false, connection: null });
  const userId = await authenticatedUserId(request);
  if (!userId) return json({ error: "請先登入管理員帳號" }, 401);

  const name = oauthCookieName(config, "connection");
  const remembered = openRecordingOAuth<RememberedYoutube>(request.cookies.get(name)?.value, config.key, "connection");
  if (!remembered || remembered.userId !== userId || remembered.clientId !== config.clientId) return json({ configured: true, connection: null });
  try {
    const { accessToken, expiresAt, refreshToken, refreshMaxAge } = await requestGoogleRecordingToken(config, { refreshToken: remembered.refreshToken });
    const response = json({ configured: true, connection: {
      channelId: remembered.channelId, channelTitle: remembered.channelTitle, accessToken, expiresAt, remembered: true,
    } });
    if (refreshToken && refreshToken !== remembered.refreshToken) {
      response.cookies.set(name, sealRecordingOAuth({ ...remembered, refreshToken, expiresAt: Date.now() + refreshMaxAge * 1000 }, config.key, "connection"), oauthCookieOptions(config, refreshMaxAge));
    }
    return response;
  } catch (error) {
    if (error instanceof RecordingOAuthError && ["revoked", "scopes"].includes(error.reason)) {
      const response = json({ configured: true, connection: null, expired: true });
      response.cookies.set(name, "", oauthCookieOptions(config, 0));
      return response;
    }
    return json({ error: "暫時無法續接 YouTube，上傳前可重試或使用單次連線。" }, 503);
  }
}

export async function POST(request: NextRequest) {
  const config = readRecordingOAuthConfig();
  if (!config || request.nextUrl.origin !== config.origin || request.headers.get("origin") !== config.origin) return json({ error: "此網站尚未啟用記住 YouTube 連線" }, 403);
  const userId = await authenticatedUserId(request);
  if (!userId) return json({ error: "請先登入管理員帳號" }, 401);
  const body = await request.json().catch(() => null);
  const { url, state } = startRecordingOAuth(config, userId, body?.fromAdmin === true);
  const response = json({ authorizationUrl: url });
  response.cookies.set(oauthCookieName(config, "authorize"), sealRecordingOAuth(state, config.key, "authorize"), oauthCookieOptions(config, authorizationMaxAge));
  return response;
}

export async function DELETE(request: NextRequest) {
  const config = readRecordingOAuthConfig();
  if (!config || request.nextUrl.origin !== config.origin || request.headers.get("origin") !== config.origin) return json({ error: "此網站尚未啟用記住 YouTube 連線" }, 403);
  if (!await authenticatedUserId(request)) return json({ error: "請先登入管理員帳號" }, 401);
  const response = json({ ok: true });
  for (const purpose of ["connection", "authorize"] as const) response.cookies.set(oauthCookieName(config, purpose), "", oauthCookieOptions(config, 0));
  return response;
}
