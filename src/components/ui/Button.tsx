"use client";
import React from "react";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "outline" | "secondary";
  size?: "sm" | "md" | "lg";
  children: React.ReactNode;
}

export function Button({
  variant = "primary",
  size = "md",
  className = "",
  disabled,
  children,
  ...props
}: ButtonProps) {
  const base =
    "inline-flex items-center justify-center gap-2 font-bold border rounded-xl text-base cursor-pointer transition-colors disabled:opacity-60 disabled:cursor-not-allowed min-h-[46px]";

  const variants: Record<string, string> = {
    primary: "bg-[#3d8b40] text-white border-transparent hover:bg-[#337636]",
    outline:
      "bg-white text-[#1f4d2b] border-2 border-[#1f4d2b]/20 hover:bg-[#e8f5e9]",
    secondary:
      "bg-[#1f4d2b]/10 text-[#1f4d2b] border-transparent hover:bg-[#1f4d2b]/20",
  };

  const sizes: Record<string, string> = {
    sm: "px-3 py-1.5 text-sm",
    md: "px-4 py-2 text-base",
    lg: "px-6 py-3 text-lg",
  };

  return (
    <button
      className={`${base} ${variants[variant]} ${sizes[size]} ${className}`}
      disabled={disabled}
      {...props}
    >
      {children}
    </button>
  );
}
