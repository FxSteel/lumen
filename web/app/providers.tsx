'use client'

import React, { ReactNode } from 'react'
import { AuthProvider } from '@/lib/auth-provider'
import { WorkspaceProvider } from '@/lib/workspace-provider'
import { ThemeProvider } from '@/lib/theme-provider'
import { TooltipProvider } from '@/components/ui/tooltip'

export { AuthProvider, useAuth } from '@/lib/auth-provider'
export { useWorkspace, useActiveWorkspace } from '@/lib/workspace-provider'
export { useTheme } from '@/lib/theme-provider'

/**
 * Root provider component that wraps the entire app.
 * Includes AuthProvider, WorkspaceProvider, and ThemeProvider.
 */
interface RootProvidersProps {
  children: ReactNode
}

export function RootProviders({ children }: RootProvidersProps) {
  return (
    <AuthProvider>
      <WorkspaceProvider>
        <ThemeProvider>
          {/* Requerido por los Tooltip de shadcn/ReUI */}
          <TooltipProvider delayDuration={300}>{children}</TooltipProvider>
        </ThemeProvider>
      </WorkspaceProvider>
    </AuthProvider>
  )
}
