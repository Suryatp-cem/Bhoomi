"use client";
import React from "react";

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: "default" | "success" | "warning" | "error";
  children: React.ReactNode;
}

export function Badge({ variant = "default", className = "", ...props }: BadgeProps) {
  const variants: Record<string, string> = {
    default: "bg-[#1f4d2b]/10 text-[#1f4d2b] border border-[#1f4d2b]/20",
    success: "bg-[#3d8b40]/10 text-[#3d8b40] border border-[#3d8b40]/30",
    warning: "bg-[#8b5a2b]/10 text-[#8b5a2b] border border-[#8b5a2b]/30",
    error: "bg-[#b42318]/10 text-[#b42318] border border-[#b42318]/30",
  };

  return (
    <span
      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${variants[variant]} ${className}`}
      {...props}
    />
  );
}
