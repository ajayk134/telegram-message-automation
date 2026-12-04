import { Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import { Spinner } from "./components/ui";
import { useApp } from "./store";
import Accounts from "./pages/Accounts";
import Analytics from "./pages/Analytics";
import Campaigns from "./pages/Campaigns";
import Groups from "./pages/Groups";
import Login from "./pages/Login";
import Logs from "./pages/Logs";
import Overview from "./pages/Overview";
import Settings from "./pages/Settings";

export default function App() {
  const { admin, loading } = useApp();

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center text-brand-600">
        <Spinner className="h-8 w-8" />
      </div>
    );
  }

  if (!admin) return <Login />;

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Overview />} />
        <Route path="/accounts" element={<Accounts />} />
        <Route path="/campaigns" element={<Campaigns />} />
        <Route path="/groups" element={<Groups />} />
        <Route path="/analytics" element={<Analytics />} />
        <Route path="/logs" element={<Logs />} />
        <Route path="/settings" element={<Settings />} />
      </Route>
    </Routes>
  );
}
