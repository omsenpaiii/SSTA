import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { getAdminSnapshot } from "@/lib/admin-data";
import { hasActiveCpp20218Enrollment, isActiveCpp20218Assignment } from "@/lib/cpp20218-access";
import { processAssignmentUpload } from "@/lib/assignment-upload-server";
import { getSupabaseAdmin } from "@/lib/supabase";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const admin = await requireAdmin();
    const supabase = getSupabaseAdmin();

    if (!supabase) {
      return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });
    }

    const body = request.headers.get("content-type")?.includes("application/json") ? await request.clone().json() : Object.fromEntries((await request.clone().formData()).entries());
    const userKey = String(body.userKey ?? "").trim();
    const assignmentKey = String(body.assignmentKey ?? "").trim();
    if (!userKey || !assignmentKey) return NextResponse.json({ error: "Missing student or cluster details." }, { status: 400 });

    const [enrolled, activeAssignment] = await Promise.all([
      hasActiveCpp20218Enrollment(supabase, userKey),
      isActiveCpp20218Assignment(supabase, assignmentKey),
    ]);
    if (!enrolled) return NextResponse.json({ error: "Student is not actively enrolled in CPP20218." }, { status: 403 });
    if (!activeAssignment) return NextResponse.json({ error: "This cluster is not available." }, { status: 403 });

    const result = await processAssignmentUpload(request, supabase, userKey, assignmentKey, admin.email);
    return NextResponse.json("success" in result ? { ...result, snapshot: await getAdminSnapshot(admin.email) } : result);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unauthorized admin request." },
      { status: error instanceof Error && error.message.includes("Unauthorized") ? 401 : 400 },
    );
  }
}
