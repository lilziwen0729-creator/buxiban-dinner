import type { Metadata } from "next";
import StandaloneCourseRecordings from "./StandaloneCourseRecordings";
import { COURSE_RECORDINGS_MANIFEST } from "@/lib/adminLoginDestination";

export const metadata: Metadata = {
  title: "課程錄影｜方華補習班",
  robots: { index: false, follow: false },
  manifest: COURSE_RECORDINGS_MANIFEST,
};

export default function CourseRecordingsPage() {
  return <StandaloneCourseRecordings />;
}
