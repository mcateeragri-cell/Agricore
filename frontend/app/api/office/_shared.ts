import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

import {
  getAuthenticatedUserContext,
} from "@/lib/auth/require-permission";

import { officeRights, officeBranchIds } from "@/lib/service/office-review";

export async function createOfficeSupabase() {
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },

        setAll(cookiesToSet) {
          for (const {
            name,
            value,
            options,
          } of cookiesToSet) {
            try {
              cookieStore.set(
                name,
                value,
                options,
              );
            } catch {
              /*
               * Some server contexts do not permit
               * cookie writes.
               */
            }
          }
        },
      },
    },
  );
}

export async function getOfficeAuth() {
  const supabase =
    await createOfficeSupabase();

  const context =
    await getAuthenticatedUserContext();

  if (!context) {
    return {
      supabase,
      user: null,
      userId: "",
      email: "",
      fullName: "",
      platformRole: null,
      companyId: "",
      companyName: "",
      companySlug: "",
      role: "",
      permissions: [] as string[],
      canReview: false,
      canDecide: false, canInvoice: false, branchIds: [] as string[], financeBranchIds: [] as string[], branchId: null as string|null, financeBranchId:null as string|null,
      error: "You must be signed in.",
    };
  }

  const role = normaliseRole(
    context.role,
  );

  const rights=officeRights(role,context.permissions,context.operationsScope);
  const branchIds=officeBranchIds(context.activeBranchId,context.accessibleOperationalBranchIds);
  const financeBranchIds=officeBranchIds(context.activeFinanceBranchId,context.accessibleFinanceBranchIds);

  return {
    supabase,
    user: {
      id: context.userId,
      email: context.email,
    },
    userId: context.userId,
    email: context.email,
    fullName: context.fullName,
    platformRole:
      context.platformRole,
    companyId: context.companyId,
    companyName: context.companyName,
    companySlug: context.companySlug,
    role,
    permissions:
      context.permissions,
    ...rights, branchIds, financeBranchIds, branchId:context.activeBranchId, financeBranchId:context.activeFinanceBranchId,
    error: null,
  };
}

export function normaliseStatus(
  value: string | null | undefined,
) {
  return (value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
}

function normaliseRole(
  value: string | null | undefined,
) {
  return (value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
}