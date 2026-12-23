export type UserRole = 'tenant' | 'landlord' | 'arbiter'
export type DashboardTab = 'landlord' | 'tenant' | 'arbiter'

export function getDefaultDashboardTab(role: UserRole | undefined): DashboardTab {
  if (role === 'landlord') return 'landlord'
  if (role === 'arbiter') return 'arbiter'
  return 'tenant'
}

export function canAccessDashboardTab(role: UserRole | undefined, tab: DashboardTab): boolean {
  if (!role) return false
  if (tab === 'arbiter') return role === 'arbiter'
  return role === tab
}
