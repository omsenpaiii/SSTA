import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { hasActiveCpp20218Enrollment } from "@/lib/cpp20218-access";
import { getSupabaseAdmin } from "@/lib/supabase";

export const runtime = "nodejs";

// Existing checkout links must not start a new payment for clusters included in active enrolment.
export async function POST() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Please sign in to access your course." }, { status: 401 });
  const db = getSupabaseAdmin();
  if (!db) return NextResponse.json({ error: "Student access is not available." }, { status: 503 });
  try {
    if (!await hasActiveCpp20218Enrollment(db, user.id)) {
      return NextResponse.json({ error: "Please contact SSTA about your course access." }, { status: 403 });
    }
    return NextResponse.json({ error: "All security course clusters are included in your active enrolment.", courseUrl: "/dashboard/course/certificate-ii-security-operations?tab=activities" }, { status: 409 });
  } catch {
    return NextResponse.json({ error: "Unable to verify your enrolment." }, { status: 503 });
  }
}
