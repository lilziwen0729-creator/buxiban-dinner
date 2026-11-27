import { authenticatedFetch } from "./authenticatedFetch";
import type { YoutubeConnection } from "./youtubeRecordingUpload";

const endpoint = "/api/recording-youtube";

async function request(method: string, body?: object) {
  const response = await authenticatedFetch(endpoint, { method, cache: "no-store", signal: AbortSignal.timeout(25000),
    ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || "暫時無法讀取 YouTube 連線");
  return data;
}

export async function readRememberedYoutube(): Promise<{ configured: boolean; connection: YoutubeConnection | null; expired?: boolean }> {
  return request("GET");
}

export async function rememberYoutube(fromAdmin: boolean) {
  const { authorizationUrl } = await request("POST", { fromAdmin });
  const url = new URL(authorizationUrl);
  if (url.origin !== "https://accounts.google.com" || url.pathname !== "/o/oauth2/v2/auth") throw new Error("無法開啟 Google 授權");
  window.location.assign(url);
}

export async function forgetRememberedYoutube() {
  await request("DELETE");
}
