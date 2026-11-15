"use client";
import React from "react";

export interface EmptyStateProps extends React.HTMLAttributes<HTMLDivElement> {
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({ title, description, action, className = "", ...props }: EmptyStateProps) {
  return (
    <div className={`text-center py-12 ${className}`} {...props}>
      <h3 className="text-lg font-bold text-[#1f4d2b]">{title}</h3>
      {description && <p className="mt-2 text-sm text-[#14261a]/70">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
