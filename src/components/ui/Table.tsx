"use client";
import React from "react";

export interface TableProps extends React.HTMLAttributes<HTMLTableElement> {
  children: React.ReactNode;
}

export function Table({ children, ...props }: TableProps) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left text-sm" {...props}>
        {children}
      </table>
    </div>
  );
}

export function TableHeader(children: React.ReactNode) {
  return <thead>{children}</thead>;
}

export function TableBody(children: React.ReactNode) {
  return <tbody>{children}</tbody>;
}

export function TableRow(children: React.ReactNode) {
  return <tr className="border-b border-[#1f4d2b]/10">{children}</tr>;
}

export function TableCell(children: React.ReactNode) {
  return <td className="p-3">{children}</td>;
}

export function TableHead(children: React.ReactNode) {
  return <th className="p-3 font-bold text-[#1f4d2b]/80 text-xs uppercase tracking-wider">{children}</th>;
}
