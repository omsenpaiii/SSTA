import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { hasActiveCpp20218Enrollment, isActiveCpp20218Assignment } from "@/lib/cpp20218-access";
import { processAssignmentUpload } from "@/lib/assignment-upload-server";
import { getSupabaseAdmin } from "@/lib/supabase";

export const runtime = "nodejs";

type SubmitRouteProps = { params: Promise<{ assignmentKey: string }> };

export async function POST(request: Request, { params }: SubmitRouteProps) {
  try {
    const user = await getCurrentUser();
    const supabase = getSupabaseAdmin();
    if (!user || !supabase) {
      return NextResponse.json({ error: "Student access is not available." }, { status: 401 });
    }
    const { assignmentKey } = await params;
    const [enrolled, activeAssignment] = await Promise.all([
      hasActiveCpp20218Enrollment(supabase, user.id),
      isActiveCpp20218Assignment(supabase, assignmentKey),
    ]);
    if (!enrolled) return NextResponse.json({ error: "Your enrolment is not active. Contact SSTA for access." }, { status: 403 });
    if (!activeAssignment) return NextResponse.json({ error: "This assignment is not available." }, { status: 403 });
    return NextResponse.json(await processAssignmentUpload(request, supabase, user.id, assignmentKey));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to upload assessment." }, { status: 400 });
  }
}
