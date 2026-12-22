"use client";

import {
  usePathname,
} from "next/navigation";
import {
  useCallback,
  useEffect,
  useState,
} from "react";

import { clearViews } from "@/lib/directory-view-memory";
import { workspaceKey } from "@/lib/customer-machine-workspace";
import DesktopSidebar from "./navigation/desktop-sidebar";
import MobileBottomNav from "./navigation/mobile-bottom-nav";
import MobileDrawer from "./navigation/mobile-drawer";
import MobileTopBar from "./navigation/mobile-top-bar";
import SubscriptionAccessGate from "./platform/subscription-access-gate";
import AssistantLauncher from "./assistant/AssistantLauncher";
import ModuleAccessGate from "./platform/module-access-gate";
import CompanyThemeProvider from "./theme/company-theme-provider";
import GlobalSearch from "./search/global-search";
import MfaAccessGate from "./security/mfa-access-gate";
import {
  NavigationUserProvider,
  useNavigationUser,
} from "./navigation/use-navigation-user";

type AppShellProps = Readonly<{
  children: React.ReactNode;
}>;

const shelllessRoutes = [
  "/",
  "/about",
  "/agricultural-crm",
  "/agricultural-engineer-software",
  "/agricultural-engineering-software",
  "/agricultural-invoicing-software",
  "/blog",
  "/contact",
  "/cookies",
  "/demo",
  "/farm-machinery-workshop-software",
  "/features",
  "/field-service-management-agriculture",
  "/forgot-password",
  "/founding-customers",
  "/industries",
  "/login",
  "/mfa",
  "/machinery-service-management-software",
  "/mobile-job-sheets-agricultural-engineers",
  "/network",
  "/onboarding",
  "/passport",
  "/portal",
  "/pricing",
  "/privacy",
  "/reset-password",
  "/roi-calculator",
  "/security",
  "/select-company",
  "/signup",
  "/terms",
  "/unauthorised",
  "/workshop-scheduling-software",
];

export default function AppShell({
  children,
}: AppShellProps) {
  const pathname = usePathname();

  const isShelllessRoute =
    shelllessRoutes.some(
      (route) =>
        pathname === route ||
        pathname.startsWith(
          `${route}/`,
        ),
    );

  if (isShelllessRoute) return <>{children}</>;
  return (
    <NavigationUserProvider>
      <WorkspaceShell pathname={pathname}>{children}</WorkspaceShell>
    </NavigationUserProvider>
  );
}

function WorkspaceShell({ children, pathname }: AppShellProps & { pathname: string }) {
  const [
    mobileMenuOpen,
    setMobileMenuOpen,
  ] = useState(false);

  const {
    userState,
    loading,
    switchingCompany,
    switchingBranch,
    error: companyError,
    switchCompany,
    switchBranch,
  } = useNavigationUser();

  const viewScope = workspaceKey(userState);
  useEffect(() => () => clearViews(), [viewScope]);

  const closeMobileMenu =
    useCallback(() => {
      setMobileMenuOpen(false);
    }, []);

  useEffect(() => {
    closeMobileMenu();
  }, [
    pathname,
    closeMobileMenu,
  ]);

  return (
    <div className="min-h-dvh w-full min-w-0 overflow-x-clip lg:flex">
      <CompanyThemeProvider
        companyId={userState.activeCompany?.id ?? null}
      />

      <DesktopSidebar
        pathname={pathname}
        userState={userState}
        loading={loading}
        switchingCompany={
          switchingCompany
        }
        companyError={companyError}
        switchingBranch={switchingBranch}
        onSwitchCompany={switchCompany}
        onSwitchBranch={switchBranch}
      />

      <div className="w-full min-w-0 flex-1">
        {userState.enabledFeatures.includes("global_search") ? (
          <div className="lg:flex lg:items-center lg:justify-end lg:border-b lg:border-[var(--border-soft)] lg:bg-[var(--surface)] lg:px-5 lg:py-2">
            <GlobalSearch />
          </div>
        ) : null}

        <MobileTopBar
          searchEnabled={userState.enabledFeatures.includes("global_search")}
          onOpenMenu={() =>
            setMobileMenuOpen(true)
          }
        />

        {userState.activeCompany?.slug?.startsWith("demo-") && (
          <div className="border-b border-amber-300 bg-amber-50 px-4 py-2 text-center text-xs font-black uppercase tracking-[0.12em] text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
            Demo company · Sample data only · Reset from Platform → Demo companies
          </div>
        )}

        <main className="w-full min-w-0 overflow-x-clip pb-[calc(5rem+env(safe-area-inset-bottom))] lg:pb-0">
          <MfaAccessGate loading={loading}>
            <SubscriptionAccessGate>
              <ModuleAccessGate pathname={pathname} enabledFeatures={userState.enabledFeatures} loading={loading}>
                {children}
              </ModuleAccessGate>
              <AssistantLauncher key={userState.activeCompany?.id ?? "none"} userState={userState} loading={loading} />
              </SubscriptionAccessGate>
          </MfaAccessGate>
        </main>
      </div>

      {mobileMenuOpen && <MobileDrawer
        open={mobileMenuOpen}
        pathname={pathname}
        userState={userState}
        loading={loading}
        switchingCompany={
          switchingCompany
        }
        companyError={companyError}
        switchingBranch={switchingBranch}
        onSwitchCompany={switchCompany}
        onSwitchBranch={switchBranch}
        onClose={closeMobileMenu}
      />}

      <MobileBottomNav
        pathname={pathname}
        userState={userState}
        onOpenMore={() =>
          setMobileMenuOpen(true)
        }
      />
    </div>
  );
}