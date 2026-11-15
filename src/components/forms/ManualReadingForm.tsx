"use client";
import React from "react";

export interface ManualReadingFormProps {
  onSubmit: (data: { farmId: string; sensorId: string; soilMoisture?: number; temperature?: number; humidity?: number }) => void;
  className?: string;
}

export function ManualReadingForm({ onSubmit, className = "" }: ManualReadingFormProps) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        onSubmit({
          farmId: formData.get("farmId")?.toString() ?? "",
          sensorId: formData.get("sensorId")?.toString() ?? "",
          soilMoisture: formData.get("soilMoisture") ? Number(formData.get("soilMoisture")) : undefined,
          temperature: formData.get("temperature") ? Number(formData.get("temperature")) : undefined,
          humidity: formData.get("humidity") ? Number(formData.get("humidity")) : undefined,
        });
      }}
      className={`space-y-4 ${className}`}
    >
      <div>
        <label className="block text-sm font-bold text-[#14261a] mb-1">Farm ID</label>
        <input name="farmId" type="number" className="w-full min-h-[46px] rounded-xl border border-[#1f4d2b]/18 px-3 py-2 text-[#14261a] focus:border-[#3d8b40] focus:outline-none" required />
      </div>
      <div>
        <label className="block text-sm font-bold text-[#14261a] mb-1">Sensor ID</label>
        <input name="sensorId" className="w-full min-h-[46px] rounded-xl border border-[#1f4d2b]/18 px-3 py-2 text-[#14261a] focus:border-[#3d8b40] focus:outline-none" required />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label className="block text-sm font-bold text-[#14261a] mb-1">Soil Moisture (%)</label>
          <input name="soilMoisture" type="number" step="0.1" className="w-full min-h-[46px] rounded-xl border border-[#1f4d2b]/18 px-3 py-2 text-[#14261a] focus:border-[#3d8b40] focus:outline-none" />
        </div>
        <div>
          <label className="block text-sm font-bold text-[#14261a] mb-1">Temperature (°C)</label>
          <input name="temperature" type="number" step="0.1" className="w-full min-h-[46px] rounded-xl border border-[#1f4d2b]/18 px-3 py-2 text-[#14261a] focus:border-[#3d8b40] focus:outline-none" />
        </div>
        <div>
          <label className="block text-sm font-bold text-[#14261a] mb-1">Humidity (%)</label>
          <input name="humidity" type="number" step="0.1" className="w-full min-h-[46px] rounded-xl border border-[#1f4d2b]/18 px-3 py-2 text-[#14261a] focus:border-[#3d8b40] focus:outline-none" />
        </div>
      </div>
      <Button type="submit" variant="primary" className="w-full">
        Submit Reading
      </Button>
    </form>
  );
}

import { Button } from "../ui/Button";
