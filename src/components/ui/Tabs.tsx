"use client";
import React, { ReactNode } from "react";

export interface TabsProps {
  value: string;
  onValueChange: (value: string) => void;
  children: ReactNode;
}

export interface TabsListProps extends React.HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
}

export interface TabsTriggerProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  value: string;
  children: ReactNode;
}

export interface TabsContentProps extends React.HTMLAttributes<HTMLDivElement> {
  value: string;
  children: ReactNode;
}

export function Tabs({ value, onValueChange, children }: TabsProps) {
  return <div className="w-full">{children}</div>;
}

export function TabsList({ children, ...props }: TabsListProps) {
  return (
    <div
      className="inline-flex h-10 items-center justify-center rounded-xl bg-[#1f4d2b]/10 p-1"
      {...props}
    >
      {children}
    </div>
  );
}

export function TabsTrigger({ value, active, onClick, children, ...props }: TabsTriggerProps & { active?: boolean; onClick?: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
        active ? "bg-[#3d8b40] text-white" : "text-[#1f4d2b]/60 hover:text-[#1f4d2b]"
      }`}
      {...props}
    >
      {children}
    </button>
  );
}

export function TabsContent({ value, children, ...props }: TabsContentProps) {
  return <div className="mt-4" {...props}>{children}</div>;
}
