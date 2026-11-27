export const COURSE_RECORDINGS_PATH = "/admin/course-recordings";
export const COURSE_RECORDINGS_LOGIN = `/admin-login?next=${encodeURIComponent(COURSE_RECORDINGS_PATH)}`;

export function getAdminLoginDestination(search: string) {
  return new URLSearchParams(search).get("next") === COURSE_RECORDINGS_PATH ? COURSE_RECORDINGS_PATH : "/admin";
}
