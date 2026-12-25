import { LayoutDashboard, Users, UserPlus, FileText, Handshake } from 'lucide-react';

export const navLinks = [
  { href: '/dashboard',              label: 'Dashboard', icon: LayoutDashboard },
  { href: '/dashboard/customers',    label: 'Policies',  icon: Users           },
  { href: '/dashboard/customers/new',label: 'Add Policy',icon: UserPlus        },
  { href: '/dashboard/referrals',    label: 'Referrals', icon: Handshake       },
  { href: '/dashboard/claims',       label: 'Claims',    icon: FileText        },
];
