import { NextRequest, NextResponse } from "next/server";
import { oauthCookieName, oauthCookieOptions, openRecordingOAuth, readGoogleRecordingChannel, readRecordingOAuthConfig,
  RecordingOAuthError, requestGoogleRecordingToken, sealRecordingOAuth, type OAuthState } from "@/lib/recordingYoutubeOAuth";

export async function GET(request: NextRequest) {
  const config = readRecordingOAuthConfig();
  if (!config || request.nextUrl.origin !== config.origin) return new NextResponse("YouTube authorization is unavailable.", { status: 403 });
  const name = oauthCookieName(config, "authorize");
  const state = openRecordingOAuth<OAuthState>(request.cookies.get(name)?.value, config.key, "authorize");
  const returnPath = state?.returnPath === "/admin?tab=courseRecordings" ? state.returnPath : "/admin/course-recordings";
  const redirect = (result: string) => {
    const url = new URL(returnPath, config.origin);
    url.searchParams.set("youtube", result);
    const response = NextResponse.redirect(url, { headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
    response.cookies.set(name, "", oauthCookieOptions(config, 0));
    return response;
  };

  const params = request.nextUrl.searchParams;
  if (!state || params.get("state") !== state.state) {
    return new NextResponse("This YouTube authorization has expired. Return to Course Recordings and try again.", { status: 400, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  }
  const code = params.get("code");
  if (params.has("error") || !code || code.length > 2048) return redirect("cancelled");

  try {
    const { accessToken, refreshToken, refreshMaxAge } = await requestGoogleRecordingToken(config, { code, verifier: state.verifier });
    if (!refreshToken) return redirect("no_refresh");
    const channel = await readGoogleRecordingChannel(accessToken);
    const response = redirect("saved");
    response.cookies.set(oauthCookieName(config, "connection"), sealRecordingOAuth({ ...channel, userId: state.userId, clientId: config.clientId,
      refreshToken, expiresAt: Date.now() + refreshMaxAge * 1000 }, config.key, "connection"), oauthCookieOptions(config, refreshMaxAge));
    return response;
  } catch (error) {
    return redirect(error instanceof RecordingOAuthError ? error.reason : "unavailable");
  }
}
