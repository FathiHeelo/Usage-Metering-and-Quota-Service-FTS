import {
  ArrowRight,
  BookOpen,
  Gauge,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Server,
  Users,
  WalletCards,
  X,
  Zap,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import type { Account, Page } from "../types";

export function AppShell({
  page,
  setPage,
  account,
  onDisconnect,
  children,
}: {
  page: Page;
  setPage: (page: Page) => void;
  account: Account;
  onDisconnect: () => void;
  children: ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const navItems: Array<{ id: Page; label: string; icon: typeof LayoutDashboard }> = [
    { id: "dashboard", label: "Overview", icon: LayoutDashboard },
    { id: "users", label: "Users", icon: Users },
    { id: "plans", label: "Plans", icon: WalletCards },
    { id: "playground", label: "Usage playground", icon: Zap },
    { id: "history", label: "Request history", icon: History },
  ];
  const go = (target: Page) => { setPage(target); setMenuOpen(false); window.scrollTo({ top: 0, behavior: "smooth" }); };
  return (
    <div className="app-shell">
      <aside className={`sidebar ${menuOpen ? "sidebar-open" : ""}`}>
        <div className="sidebar-top">
          <div className="brand brand-light"><span className="brand-mark"><Gauge size={21} /></span><span>Quota Console</span></div>
          <button className="sidebar-close" onClick={() => setMenuOpen(false)} aria-label="Close navigation"><X /></button>
        </div>
        <nav aria-label="Primary navigation">
          <span className="nav-label">Workspace</span>
          {navItems.map((item) => {
            const Icon = item.icon;
            return <button key={item.id} className={`nav-item ${page === item.id ? "active" : ""}`} onClick={() => go(item.id)}><Icon size={19} /><span>{item.label}</span></button>;
          })}
        </nav>
        <div className="sidebar-guide">
          <div className="guide-icon"><BookOpen size={18} /></div>
          <strong>How quotas work</strong>
          <p>Both account and user limits must pass before units are recorded.</p>
          <button onClick={() => go("playground")}>Try a request <ArrowRight size={14} /></button>
        </div>
        <div className="sidebar-account">
          <div className="avatar">{account.name.slice(0, 2).toUpperCase()}</div>
          <div><strong>{account.name}</strong><span>Connected account</span></div>
          <button onClick={onDisconnect} aria-label="Disconnect API key" title="Disconnect"><LogOut size={17} /></button>
        </div>
      </aside>
      {menuOpen && <button className="sidebar-backdrop" onClick={() => setMenuOpen(false)} aria-label="Close navigation" />}
      <div className="app-main">
        <header className="topbar">
          <button className="menu-button" onClick={() => setMenuOpen(true)} aria-label="Open navigation"><Menu /></button>
          <div className="topbar-context"><span className="status-dot" /><div><small>Active account</small><strong>{account.name}</strong></div></div>
          <div className="topbar-actions"><span className="api-status"><Server size={15} /> API connected</span><button className="button button-ghost" onClick={onDisconnect}><LogOut size={17} /><span>Disconnect</span></button></div>
        </header>
        <div className="page-wrap">{children}</div>
      </div>
    </div>
  );
}
