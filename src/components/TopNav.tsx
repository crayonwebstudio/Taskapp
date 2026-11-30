'use client'

import { useRouter, usePathname } from 'next/navigation'
import { Camera, LayoutDashboard, Download, Trash2, Clock, Settings as SettingsIcon, LogOut } from 'lucide-react'
import { Button } from '@/components/ui/button'

// Shared top menu, shown beside the Dashboard on every main page.
// Dashboard, Download, Cleanup, Inactive Log, Settings, Logout.
// Compact on purpose: small buttons, labels hidden on narrow screens
// (icons only), so Settings and Logout are never cut off at the edge.
export default function TopNav({ subtitle }: { subtitle: string }) {
  const router = useRouter()
  const pathname = usePathname()

  const handleLogout = () => {
    localStorage.removeItem('token')
    document.cookie = 'token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT'
    router.push('/login')
  }

  const items = [
    { href: '/', label: 'Dashboard', icon: LayoutDashboard },
    { href: '/download', label: 'Download', icon: Download },
    { href: '/cleanup', label: 'Cleanup', icon: Trash2 },
    { href: '/inactive-log', label: 'Inactive Log', icon: Clock },
    { href: '/settings', label: 'Settings', icon: SettingsIcon },
  ]

  return (
    <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
      <div className="container flex min-h-16 flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-2">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Camera className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight">Task Tracking App</h1>
            <p className="text-xs text-muted-foreground">{subtitle}</p>
          </div>
        </div>
        <nav className="flex flex-wrap items-center gap-1.5" aria-label="Main menu">
          {items.map(({ href, label, icon: Icon }) => (
            <Button
              key={href}
              variant={pathname === href ? 'default' : 'outline'}
              size="sm"
              title={label}
              className="h-8 px-2 text-xs"
              onClick={() => router.push(href)}
            >
              <Icon className="h-4 w-4" />
              <span className="hidden lg:inline">{label}</span>
            </Button>
          ))}
          <Button variant="outline" size="sm" title="Logout" className="h-8 px-2 text-xs" onClick={handleLogout}>
            <LogOut className="h-4 w-4" />
            <span className="hidden lg:inline">Logout</span>
          </Button>
        </nav>
      </div>
    </header>
  )
}
