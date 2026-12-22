import { timingSafeEqual } from "node:crypto";
import { requireApiModule } from "@/lib/modules/api-access";
import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUserContext } from "@/lib/auth/require-permission";
import { processAtlasQueue } from "@/lib/atlas/processor";
import { createSupabaseAdmin } from "@/lib/payments/supabase-admin";
import { canManageCompany } from "@/lib/platform/core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function cronAuthorised(request: NextRequest) {
  const header = request.headers.get("authorization") || "";
  const match = header.match(/^Bearer\s+(\S+)$/i);

  const expected =
    process.env.CRON_SECRET?.trim() ||
    process.env.AGRICORE_CRON_SECRET?.trim() ||
    "";

  if (!expected || !match) return false;

  const supplied = Buffer.from(match[1]);
  const secret = Buffer.from(expected);

  return (
    supplied.length === secret.length &&
    timingSafeEqual(supplied, secret)
  );
}

async function manualContext() {
  const auth = await getAuthenticatedUserContext();
  return canManageCompany(auth) ? auth : null;
}

async function run(request: NextRequest) {
  try {
    const isCron = cronAuthorised(request);
    let companyId: string | null = null;

    if (!isCron) {
      const moduleGate = await requireApiModule(
        "atlas_intelligence"
      );

      if (moduleGate) return moduleGate;

      const auth = await manualContext();

      if (!auth || !auth.companyId) {
        return NextResponse.json(
          { error: "Unauthorised." },
          { status: 401 }
        );
      }

      companyId = auth.companyId;
    }

    const admin = createSupabaseAdmin();

    const result = await processAtlasQueue(
      admin,
      100,
      companyId
    );

    return NextResponse.json(
      { success: true, ...result },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (error) {
    console.error("Atlas worker failed:", error);

    return NextResponse.json(
      { error: "Atlas worker failed." },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  return run(request);
}

export async function POST(request: NextRequest) {
  return run(request);
}