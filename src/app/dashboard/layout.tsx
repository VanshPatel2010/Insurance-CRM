import { AccountBoundary } from "@/components/AccountBoundary";
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/authOptions';
import { redirect } from 'next/navigation';
import Sidebar from '@/components/Sidebar';
import TopBar from '@/components/TopBar';
import MobileTabBar from '@/components/MobileTabBar';

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);
  
  if (!session?.user?.id) {
    redirect('/login');
  }

  return (
    <AccountBoundary agentId={session.user.id}>
    <div className="app-shell">
      <Sidebar />
      <div className="main-wrapper">
        <TopBar />
        <main className="page-content">
          {children}
        </main>
      </div>
      {/* Mobile bottom tab bar — hidden on desktop via CSS */}
      <MobileTabBar />
    </div>
    </AccountBoundary>
  );
}
