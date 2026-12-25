'use client';
import { navLinks } from './navigation';
import { isCurrentSection } from '@/lib/policyView';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
export default function MobileTabBar() {
  const pathname = usePathname();

  return (
    <nav className="mobile-tab-bar" aria-label="Mobile navigation">
      {navLinks.map(({ href, label, icon: Icon }) => {
        const isActive = isCurrentSection(pathname, href);

        return (
          <Link
            key={href}
            aria-current={isActive ? "page" : undefined}
            href={href}
            className={`mobile-tab${isActive ? ' active' : ''}`}
            aria-label={label}
          >
            <Icon size={20} />
            <span>{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
