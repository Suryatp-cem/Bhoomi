"use client";
import React, { useEffect, useState } from "react";

export interface ToastProps {
  message: string;
  type?: "success" | "error" | "warning";
  duration?: number;
}

export interface ToasterProps {
  className?: string;
}

export function Toast({ message, type = "success", duration = 4000 }: ToastProps) {
  const [visible, setVisible] = useState(true);

  const colors: Record<string, string> = {
    success: "bg-[#3d8b40]/90",
    error: "bg-[#b42318]/90",
    warning: "bg-[#8b5a2b]/90",
  };

  useEffect(() => {
    const t = setTimeout(() => setVisible(false), duration);
    return () => clearTimeout(t);
  }, [duration]);

  if (!visible) return null;

  return (
    <div
      className={`fixed bottom-4 right-4 px-4 py-3 rounded-xl text-white text-sm font-semibold shadow-lg z-50 ${colors[type]}`}
      role="alert"
    >
      {message}
    </div>
  );
}

export function Toaster({ className = "" }: ToasterProps) {
  return <div className={`pointer-events-none fixed bottom-4 right-4 z-50 flex flex-col gap-2 ${className}`} />;
}
