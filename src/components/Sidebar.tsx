'use client';
import { useState, useEffect } from 'react';
import { navLinks } from './navigation';
import { isCurrentSection } from '@/lib/policyView';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Shield,
  Settings,
  ChevronsLeft,
  ChevronsRight,
  Sun,
  Moon,
  X,
} from 'lucide-react';

export default function Sidebar() {
  const pathname   = usePathname();
  const [isOpen,     setIsOpen]     = useState(false);
  const [collapsed,  setCollapsed]  = useState(false);
  const [isDark,     setIsDark]     = useState(false);
  const [mounted,    setMounted]    = useState(false);

  // ── Boot: read persisted prefs ────────────────────────────────────────────────
  useEffect(() => {
    setMounted(true);

    // collapsed state
    const saved = localStorage.getItem('sidebar-collapsed');
    if (saved === 'true') setCollapsed(true);

    // dark mode (already set by layout.tsx inline script, just sync state)
    const theme = document.documentElement.getAttribute('data-theme');
    setIsDark(theme === 'dark');

    // mobile sidebar toggle
    const handleToggle = () => setIsOpen(prev => !prev);
    window.addEventListener('toggle-sidebar', handleToggle);
    return () => window.removeEventListener('toggle-sidebar', handleToggle);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const desktop = window.matchMedia('(min-width: 768px)');
    const close = () => setIsOpen(false);
    const trigger = document.querySelector<HTMLButtonElement>('.mobile-menu-btn');
    const background = document.querySelectorAll<HTMLElement>('.main-wrapper, .mobile-tab-bar');
    document.querySelector<HTMLButtonElement>('.drawer-close')?.focus();
    background.forEach(element => { element.inert = true; });
    desktop.addEventListener('change', close);
    return () => {
      desktop.removeEventListener('change', close);
      background.forEach(element => { element.inert = false; });
      trigger?.focus();
    };
  }, [isOpen]);

  // Close mobile drawer on route change
  useEffect(() => { setIsOpen(false); }, [pathname]);

  // Sync collapsed class onto .main-wrapper so it shifts with the sidebar
  useEffect(() => {
    if (!mounted) return;
    const wrapper = document.querySelector('.main-wrapper') as HTMLElement | null;
    if (wrapper) wrapper.classList.toggle('sidebar-collapsed', collapsed);
    localStorage.setItem('sidebar-collapsed', String(collapsed));
  }, [collapsed, mounted]);

  function toggleCollapse() { setCollapsed(prev => !prev); }

  function toggleDark() {
    const next = !isDark;
    setIsDark(next);
    document.documentElement.setAttribute('data-theme', next ? 'dark' : '');
    localStorage.setItem('theme', next ? 'dark' : 'light');
  }

  const isCollapsed = collapsed && mounted && !isOpen;

  return (
    <>
      <div
        className={`sidebar-overlay${isOpen ? ' active' : ''}`.trim()}
        onClick={() => setIsOpen(false)}
      />
      <aside id="agent-navigation" aria-label="Agent navigation"
        onKeyDown={event => { if (event.key === 'Escape') setIsOpen(false); }}
        className={[
        'sidebar',
        isOpen ? 'mobile-open' : '',
        isCollapsed ? 'collapsed' : '',
      ].filter(Boolean).join(' ')}>

        {/* Logo */}
        <div className="sidebar-logo">
          <div className="sidebar-logo-icon">
            <Shield size={22} />
          </div>
          {!isCollapsed && (
            <>
              <strong className="agency-brand">InsureCRM</strong>
              <p>Agent Management System</p>
            </>
          )}
        </div>

        {isOpen && (
          <button type="button" className="drawer-close" aria-label="Close navigation" onClick={() => setIsOpen(false)}>
            <X size={18} />
          </button>
        )}

        {/* Nav */}
        <nav className="sidebar-nav">
          {!isCollapsed && <span className="nav-section-label">Navigation</span>}
          {navLinks.map(({ href, label, icon: Icon }) => {
            const isActive = isCurrentSection(pathname, href);
            return (
              <Link
                key={href}
                aria-current={isActive ? "page" : undefined}
                href={href}
                title={label}
                onClick={() => setIsOpen(false)}
                className={`nav-link${isActive ? ' active' : ''}`.trim()}
              >
                <Icon size={16} className="nav-icon" />
                {!isCollapsed && <span>{label}</span>}
              </Link>
            );
          })}

          {!isCollapsed && <span className="nav-section-label">Account</span>}
          <Link
            href="/dashboard/settings"
            aria-current={pathname === '/dashboard/settings' ? 'page' : undefined}
            title="Settings"
            onClick={() => setIsOpen(false)}
            className={`nav-link${pathname.startsWith('/dashboard/settings') ? ' active' : ''}`.trim()}
          >
            <Settings size={16} className="nav-icon" />
            {!isCollapsed && <span>Settings</span>}
          </Link>
        </nav>

        {/* Footer: dark mode toggle + collapse button */}
        <div className="sidebar-footer" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {/* Dark mode toggle */}
          <button
            onClick={toggleDark}
            className="sidebar-collapse-btn"
            title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            aria-label="Toggle dark mode" aria-pressed={isDark}
          >
            {isDark
              ? <Sun  size={15} style={{ flexShrink: 0 }} />
              : <Moon size={15} style={{ flexShrink: 0 }} />
            }
            {!isCollapsed && (
              <span style={{ marginLeft: 8, fontSize: 12 }}>
                {isDark ? 'Light Mode' : 'Dark Mode'}
              </span>
            )}
          </button>

          {/* Collapse toggle — CSS hides it on mobile via .collapse-toggle-btn */}
          <button
            onClick={toggleCollapse}
            className="sidebar-collapse-btn collapse-toggle-btn"
            title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label="Toggle sidebar collapse" aria-expanded={!isCollapsed}
          >
            {isCollapsed
              ? <ChevronsRight size={15} style={{ flexShrink: 0 }} />
              : <ChevronsLeft  size={15} style={{ flexShrink: 0 }} />
            }
            {!isCollapsed && (
              <span style={{ marginLeft: 8, fontSize: 12 }}>Collapse</span>
            )}
          </button>

          {!isCollapsed && <p className="sidebar-footer-text">InsureCRM v1.0</p>}
        </div>
      </aside>
    </>
  );
}
