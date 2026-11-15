"use client";
import React from "react";

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  padding?: "none" | "sm" | "md" | "lg";
}

export function Card({ children, padding = "md", className = "", ...props }: CardProps) {
  const paddingMap: Record<string, string> = {
    none: "p-0",
    sm: "p-3",
    md: "p-6",
    lg: "p-8",
  };

  return (
    <div
      className={`card ${paddingMap[padding]} ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}
