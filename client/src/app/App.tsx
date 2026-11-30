import { useState } from "react";
import { api } from "../api";
import { Toast } from "../components/common/Toast";
import { DashboardPage } from "../features/dashboard/DashboardPage";
import { HistoryPage } from "../features/history/HistoryPage";
import { ApiKeyModal } from "../features/onboarding/ApiKeyModal";
import { Onboarding } from "../features/onboarding/Onboarding";
import { PlansPage } from "../features/plans/PlansPage";
import { PlaygroundPage } from "../features/playground/PlaygroundPage";
import { UsersPage } from "../features/users/UsersPage";
import { useRecentUsers } from "../hooks/useRecentUsers";
import { useSession } from "../hooks/useSession";
import { useToast } from "../hooks/useToast";
import type { ActivePlan, Page } from "../types";
import { AppShell } from "./AppShell";

// Application shell: owns only what several pages genuinely share
// (the connected session, recent users, the toast and the page switch).
// Everything page-specific lives in its feature folder.
export function App() {
  const { session, setSession } = useSession();
  const [page, setPage] = useState<Page>("dashboard");
  const { knownUsers, rememberUser, loadKnownUsers, clearKnownUsers } =
    useRecentUsers(session?.account.id);
  const [issuedKey, setIssuedKey] = useState<string | null>(null);
  const { toast, setToast } = useToast();
  // Bumped when usage or the account plan changes so the dashboard refetches.
  const [refreshVersion, setRefreshVersion] = useState(0);

  function updateAccountPlan(plan: ActivePlan) {
    if (!session) return;
    setSession({ ...session, accountPlan: plan });
    setRefreshVersion((value) => value + 1);
  }

  async function establishSession(apiKey: string) {
    const { account } = await api.getMe(apiKey);
    const { currentPlan: accountPlan, ...accountIdentity } = account;
    setSession({ apiKey, account: accountIdentity, accountPlan });
    loadKnownUsers(account.id);
  }

  function disconnect() {
    setSession(null);
    clearKnownUsers();
    setPage("dashboard");
    setToast({ tone: "info", message: "Disconnected. The API key was removed from this browser session." });
  }

  if (!session) {
    return (
      <>
        <Onboarding
          onConnect={async (apiKey) => {
            await establishSession(apiKey);
            setToast({ tone: "success", message: "Connected to your account." });
          }}
          onCreated={async (apiKey) => {
            setIssuedKey(apiKey);
            await establishSession(apiKey);
          }}
        />
        {issuedKey && <ApiKeyModal apiKey={issuedKey} onClose={() => setIssuedKey(null)} />}
        {toast && <Toast toast={toast} onClose={() => setToast(null)} />}
      </>
    );
  }

  return (
    <>
      <AppShell
        page={page}
        setPage={setPage}
        account={session.account}
        onDisconnect={disconnect}
      >
        {page === "dashboard" && (
          <DashboardPage
            apiKey={session.apiKey}
            account={session.account}
            accountPlan={session.accountPlan}
            refreshVersion={refreshVersion}
            onNavigate={setPage}
          />
        )}
        {page === "users" && (
          <UsersPage
            apiKey={session.apiKey}
            knownUsers={knownUsers}
            onKnownUser={rememberUser}
            notify={setToast}
          />
        )}
        {page === "plans" && (
          <PlansPage
            apiKey={session.apiKey}
            accountPlan={session.accountPlan}
            knownUsers={knownUsers}
            onAccountPlanChanged={updateAccountPlan}
            onKnownUser={rememberUser}
            notify={setToast}
          />
        )}
        {page === "playground" && (
          <PlaygroundPage
            apiKey={session.apiKey}
            accountPlan={session.accountPlan}
            knownUsers={knownUsers}
            notify={setToast}
            onUsageChanged={() => setRefreshVersion((value) => value + 1)}
          />
        )}
        {page === "history" && <HistoryPage apiKey={session.apiKey} />}
      </AppShell>
      {issuedKey && <ApiKeyModal apiKey={issuedKey} onClose={() => setIssuedKey(null)} />}
      {toast && <Toast toast={toast} onClose={() => setToast(null)} />}
    </>
  );
}
