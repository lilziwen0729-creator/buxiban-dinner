import type { Metadata } from "next";
import StandaloneCourseRecordings from "./StandaloneCourseRecordings";

export const metadata: Metadata = {
  title: "課程錄影｜方華補習班",
  robots: { index: false, follow: false },
};

export default function CourseRecordingsPage() {
  return <StandaloneCourseRecordings />;
}
