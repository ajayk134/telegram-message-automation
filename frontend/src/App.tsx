import { lazy, Suspense } from "react";
import { Route, Routes } from "react-router-dom";
import AppShell from "./components/shell/AppShell";
import { Toaster } from "./components/ui/overlay";
import { Spinner } from "./components/ui/nav";
import { useApp } from "./store";
import Login from "./pages/Login";

const Overview = lazy(() => import("./pages/Overview"));
const Accounts = lazy(() => import("./pages/Accounts"));
const Campaigns = lazy(() => import("./pages/Campaigns"));
const CampaignBuilder = lazy(() => import("./pages/CampaignBuilder"));
const Groups = lazy(() => import("./pages/Groups"));
const Analytics = lazy(() => import("./pages/Analytics"));
const Deliveries = lazy(() => import("./pages/Deliveries"));
const Automation = lazy(() => import("./pages/Automation"));
const Logs = lazy(() => import("./pages/Logs"));
const Settings = lazy(() => import("./pages/Settings"));

function PageFallback() {
  return (
    <div className="flex h-72 items-center justify-center text-primary">
      <Spinner className="h-6 w-6" />
    </div>
  );
}

export default function App() {
  const { admin, loading, theme } = useApp();

  if (loading) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-4 bg-background">
        <div className="h-10 w-10 animate-spin rounded-full border-2 border-border border-t-primary" />
        <p className="text-[13px] text-muted-foreground">Loading workspace…</p>
      </div>
    );
  }

  if (!admin) {
    return (
      <>
        <Login />
        <Toaster theme={theme} />
      </>
    );
  }

  return (
    <>
      <Suspense fallback={<PageFallback />}>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/" element={<Overview />} />
            <Route path="/accounts" element={<Accounts />} />
            <Route path="/campaigns" element={<Campaigns />} />
            <Route path="/campaigns/new" element={<CampaignBuilder />} />
            <Route path="/campaigns/:id/edit" element={<CampaignBuilder />} />
            <Route path="/groups" element={<Groups />} />
            <Route path="/deliveries" element={<Deliveries />} />
            <Route path="/automation" element={<Automation />} />
            <Route path="/analytics" element={<Analytics />} />
            <Route path="/logs" element={<Logs />} />
            <Route path="/settings" element={<Settings />} />
          </Route>
        </Routes>
      </Suspense>
      <Toaster theme={theme} />
    </>
  );
}
