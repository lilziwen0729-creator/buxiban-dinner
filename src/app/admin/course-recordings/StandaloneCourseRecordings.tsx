"use client";

import { useEffect, useState } from "react";
import CourseRecordingsTab from "@/components/admin/CourseRecordingsTab";
import { COURSE_RECORDINGS_LOGIN } from "@/lib/adminLoginDestination";
import { supabase } from "@/lib/supabase";

export default function StandaloneCourseRecordings() {
  const [authorized, setAuthorized] = useState(false);

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setAuthorized(Boolean(session));
      if (!session) window.location.replace(COURSE_RECORDINGS_LOGIN);
    });
    return () => subscription.unsubscribe();
  }, []);

  return <main className="mx-auto min-h-screen w-full max-w-7xl px-3 py-4 sm:px-6 sm:py-6">
    {authorized ? <CourseRecordingsTab standalone /> : <p role="status" className="py-12 text-center text-sm text-slate-600">正在確認管理員身分...</p>}
  </main>;
}
