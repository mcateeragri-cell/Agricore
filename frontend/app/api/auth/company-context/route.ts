import { isConnectCompany } from "@/lib/connect/private-access";
import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";

import {
  getAuthenticatedUserContext,
} from "@/lib/auth/require-permission";
import {
  createSupabaseServerClient,
} from "@/lib/supabase-server";
import { createSupabaseAdmin } from "@/lib/payments/supabase-admin";
import { loadEffectiveFeatures } from "@/lib/platform/effective-features";

const ACTIVE_COMPANY_COOKIE =
  "agricore_company_id";
const ACTIVE_BRANCH_COOKIE = "agricore_branch_id";

type CompanyMembershipRow = {
  company_id: string;
  joined_at: string | null;
};

type CompanyRow = {
  id: string;
  company_name: string;
  slug: string;
};

type SwitchCompanyRequest = {
  companyId?: unknown;
};

function cleanText(value: unknown) {
  return typeof value === "string"
    ? value.trim()
    : "";
}

async function loadAvailableCompanies(
  userId: string,
) {
  const supabase =
    await createSupabaseServerClient();

  const {
    data: membershipRows,
    error: membershipsError,
  } = await supabase
    .from("company_members")
    .select("company_id, joined_at")
    .eq("user_id", userId)
    .eq("is_active", true)
    .order("joined_at", {
      ascending: true,
    });

  if (membershipsError) {
    throw new Error(
      `Unable to load company memberships: ${membershipsError.message}`,
    );
  }

  const memberships =
    (membershipRows as
      | CompanyMembershipRow[]
      | null) ?? [];

  if (memberships.length === 0) {
    return [];
  }

  const companyIds = memberships.map(
    (membership) =>
      membership.company_id,
  );

  const {
    data: companyRows,
    error: companiesError,
  } = await supabase
    .from("companies")
    .select("id, company_name, slug")
    .in("id", companyIds)
    .eq("is_active", true);

  if (companiesError) {
    throw new Error(
      `Unable to load companies: ${companiesError.message}`,
    );
  }

  const companies =
    (companyRows as CompanyRow[] | null) ??
    [];

  const companyById = new Map(
    companies.map((company) => [
      company.id,
      company,
    ]),
  );

  return memberships.flatMap(
    (membership) => {
      const company = companyById.get(
        membership.company_id,
      );

      if (!company) {
        return [];
      }

      return [
        {
          id: company.id,
          name: cleanText(
            company.company_name,
          ),
          slug: cleanText(company.slug),
        },
      ];
    },
  );
}

export async function GET() {
  try {
    const context =
      await getAuthenticatedUserContext({ skipMfaEnforcement: true });

    if (!context) {
      return NextResponse.json(
        {
          error:
            "Authentication required.",
        },
        { status: 401 },
      );
    }

    const companies =
      await loadAvailableCompanies(
        context.userId,
      );

    const admin = createSupabaseAdmin();
    const featureState = await loadEffectiveFeatures(
      admin,
      context.companyId,
    );

    const { data: branchRows, error: branchError } = await admin
      .from("company_branches")
      .select("id,code,name,is_head_office")
      .eq("company_id", context.companyId)
      .eq("active", true)
      .order("is_head_office", { ascending: false })
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true });
    if (branchError) throw new Error(branchError.message);

    const branchOptions = (branchRows ?? []).map((branch) => ({
      id: String(branch.id),
      code: String(branch.code ?? ""),
      name: String(branch.name ?? "Depot"),
      isHeadOffice: Boolean(branch.is_head_office),
    }));

    return NextResponse.json(
      {
        user: {
          id: context.userId,
          email: context.email,
          fullName: context.fullName,
          role: context.role || null,
          platformRole:
            context.platformRole,
          permissions:
            context.permissions,
          assuranceLevel: context.assuranceLevel,
          mfaEnrolled: context.mfaEnrolled,
          mfaRequired: context.mfaRequired,
        },
        activeCompany: {
          id: context.companyId,
          name: context.companyName,
          slug: context.companySlug,
        },
        enabledFeatures: [
          ...featureState.enabledFeatures.filter(key => key !== "agricore_connect_private"),
          ...(isConnectCompany(context.companyId) ? ["agricore_connect_private"] : []),
        ],
        billingMode: featureState.billingMode,
        branches: branchOptions,
        activeBranchId: context.activeBranchId,
        activeFinanceBranchId: context.activeFinanceBranchId,
        branchAccess: {
          homeBranchId: context.homeBranchId,
          operationsScope: context.operationsScope,
          financeScope: context.financeScope,
          accessibleOperationalBranchIds: context.accessibleOperationalBranchIds,
          accessibleFinanceBranchIds: context.accessibleFinanceBranchIds,
        },
        companies,
        requiresCompanySelection:
          companies.length > 1,
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    console.error(
      "Unable to load AgriCore company context:",
      error,
    );

    return NextResponse.json(
      {
        error:
          "Unable to load company context.",
      },
      { status: 500 },
    );
  }
}

export async function POST(
  request: NextRequest,
) {
  try {
    const context =
      await getAuthenticatedUserContext({ skipMfaEnforcement: true });

    if (!context) {
      return NextResponse.json(
        {
          error:
            "Authentication required.",
        },
        { status: 401 },
      );
    }

    let body: SwitchCompanyRequest;

    try {
      body =
        (await request.json()) as
          SwitchCompanyRequest;
    } catch {
      return NextResponse.json(
        {
          error:
            "A valid JSON request body is required.",
        },
        { status: 400 },
      );
    }

    const requestedCompanyId =
      cleanText(body.companyId);

    if (!requestedCompanyId) {
      return NextResponse.json(
        {
          error:
            "companyId is required.",
        },
        { status: 400 },
      );
    }

    const companies =
      await loadAvailableCompanies(
        context.userId,
      );

    const selectedCompany =
      companies.find(
        (company) =>
          company.id ===
          requestedCompanyId,
      );

    if (!selectedCompany) {
      return NextResponse.json(
        {
          error:
            "You do not have an active membership for that company.",
        },
        { status: 403 },
      );
    }

    const cookieStore =
      await cookies();

    cookieStore.set(
      ACTIVE_COMPANY_COOKIE,
      selectedCompany.id,
      {
        httpOnly: true,
        sameSite: "lax",
        secure:
          process.env.NODE_ENV ===
          "production",
        path: "/",
        maxAge:
          60 * 60 * 24 * 365,
      },
    );


    cookieStore.delete(ACTIVE_BRANCH_COOKIE);

    return NextResponse.json(
      {
        activeCompany:
          selectedCompany,
        companies,
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    console.error(
      "Unable to switch AgriCore company:",
      error,
    );

    return NextResponse.json(
      {
        error:
          "Unable to switch company.",
      },
      { status: 500 },
    );
  }
}