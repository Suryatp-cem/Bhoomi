"use client";
import React from "react";

export interface ApiTesterProps {
  className?: string;
}

export function ApiTester({ className = "" }: ApiTesterProps) {
  const [result, setResult] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  const endpoints = [
    { label: "GET /api/sensors/readings?farm_id=1", url: "/api/sensors/readings?farm_id=1" },
    { label: "GET /api/weather?lat=10.0889&lon=77.0595", url: "/api/weather?lat=10.0889&lon=77.0595" },
  ];

  return (
    <div className={`space-y-4 ${className}`}>
      <h3 className="text-lg font-bold text-[#1f4d2b]">API Tester</h3>
      <p className="text-sm text-[#14261a]/70">Test backend endpoints directly from the UI.</p>
      <div className="space-y-2">
        {endpoints.map((ep) => (
          <button
            key={ep.label}
            onClick={async () => {
              setLoading(true);
              try {
                const res = await fetch(ep.url);
                const json = await res.json();
                setResult(JSON.stringify(json, null, 2));
              } catch (err) {
                setResult(err instanceof Error ? err.message : String(err));
              } finally {
                setLoading(false);
              }
            }}
            className="w-full text-left min-h-[46px] rounded-xl border border-[#1f4d2b]/18 px-3 py-2 text-sm text-[#14261a] hover:bg-[#e8f5e9] disabled:opacity-60"
            disabled={loading}
          >
            {ep.label}
          </button>
        ))}
      </div>
      {loading && <p className="text-sm text-[#3d8b40]">Loading...</p>}
      {result && (
        <div className="rounded-xl bg-[#1f4d2b]/5 p-3 text-xs font-mono text-[#1f4d2b]/90 overflow-x-auto">
          {result}
        </div>
      )}
    </div>
  );
}
