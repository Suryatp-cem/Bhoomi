"use client";
import React from "react";

export interface SidebarProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  className?: string;
}

export function Sidebar({ children, className = "", ...props }: SidebarProps) {
  return (
    <aside
      className={`hidden lg:flex flex-col w-64 bg-[#1f4d2b] text-white ${className}`}
      {...props}
    >
      {children}
    </aside>
  );
}

export interface SidebarItemProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  active?: boolean;
  children: React.ReactNode;
}

export function SidebarItem({ active = false, children, className = "", ...props }: SidebarItemProps) {
  return (
    <button
      className={`w-full text-left px-4 py-3 rounded-lg text-sm font-medium transition-colors ${
        active ? "bg-[#3d8b40]/20 text-white" : "text-[#ecfdf3]/80 hover:bg-[#1f4d2b]/10"
      } ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

export interface TopbarProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  className?: string;
}

export function Topbar({ children, className = "", ...props }: TopbarProps) {
  return (
    <header
      className={`sticky top-0 z-50 bg-[#1f4d2b]/95 backdrop-blur border-b border-[#1f4d2b]/30 ${className}`}
      {...props}
    >
      {children}
    </header>
  );
}

export interface NotificationBellProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  count?: number;
}

export function NotificationBell({ count = 0, ...props }: NotificationBellProps) {
  return (
    <button
      className="relative p-2 rounded-lg text-[#ecfdf3]/80 hover:bg-white/10 hover:text-white transition-colors"
      {...props}
    >
      <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
        <path d="M13.73 21a2 2 0 0 1-3.46 0" />
      </svg>
      {count > 0 && (
        <span className="absolute top-1 right-1 w-2.5 h-2.5 rounded-full bg-[#b42318] border-2 border-[#1f4d2b]" />
      )}
    </button>
  );
}
