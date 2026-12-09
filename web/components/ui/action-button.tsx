"use client"

import * as React from "react"
import { Loader2 } from "lucide-react"
import { cn } from "cn"

export interface ActionButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  isLoading?: boolean
  loadingText?: React.ReactNode
  icon?: React.ReactNode
  trailingIcon?: React.ReactNode
  spinnerClassName?: string
}

export const ActionButton = React.forwardRef<HTMLButtonElement, ActionButtonProps>(
  function ActionButton(
    {
      isLoading = false,
      loadingText,
      icon,
      trailingIcon,
      spinnerClassName = "size-3.5",
      disabled,
      className,
      children,
      type = "button",
      ...props
    },
    ref
  ) {
    const isDisabled = Boolean(disabled || isLoading)

    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        aria-busy={isLoading || undefined}
        className={cn(
          className,
          isLoading && "opacity-70 cursor-not-allowed pointer-events-none"
        )}
        {...props}
      >
        {isLoading ? (
          <>
            <Loader2 className={cn("animate-spin shrink-0", spinnerClassName)} />
            {loadingText !== undefined ? (
              <span>{loadingText}</span>
            ) : (
              children
            )}
          </>
        ) : (
          <>
            {icon}
            {children}
            {trailingIcon}
          </>
        )}
      </button>
    )
  }
)
