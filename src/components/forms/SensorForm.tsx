"use client";
import React from "react";

export interface SensorFormProps {
  onSubmit: (data: Record<string, string>[]) => void;
  initial?: Record<string, string>[];
  className?: string;
}

export function SensorForm({ onSubmit, initial = [], className = "" }: SensorFormProps) {
  const [sensors, setSensors] = React.useState(initial);

  const addSensor = () => {
    setSensors([
      ...sensors,
      { sensorName: "", sensorId: "", sensorType: "soil", associatedFarm: "", sensorLocation: "", installationDate: "", status: "active", readingValue: "" },
    ]);
  };

  const removeSensor = (index: number) => {
    setSensors(sensors.filter((_, i) => i !== index));
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        const names = formData.getAll("sensorName");
        const ids = formData.getAll("sensorId");
        const types = formData.getAll("sensorType");
        const farms = formData.getAll("associatedFarm");
        const locations = formData.getAll("sensorLocation");
        const dates = formData.getAll("installationDate");
        const statuses = formData.getAll("status");
        const values = formData.getAll("readingValue");

        const data = names.map((name, i) => ({
          sensorName: String(name),
          sensorId: String(ids[i] ?? ""),
          sensorType: String(types[i] ?? "soil"),
          associatedFarm: String(farms[i] ?? ""),
          sensorLocation: String(locations[i] ?? ""),
          installationDate: String(dates[i] ?? ""),
          status: String(statuses[i] ?? "active"),
          readingValue: String(values[i] ?? ""),
        }));
        onSubmit(data);
      }}
      className={`space-y-4 ${className}`}
    >
      {sensors.map((s, i) => (
        <div key={i} className="border border-[#1f4d2b]/15 rounded-xl p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-[#1f4d2b]">Sensor {i + 1}</h3>
            {sensors.length > 1 && (
              <button
                type="button"
                onClick={() => removeSensor(i)}
                className="text-red-700 hover:bg-red-50 rounded px-2 py-1 text-xs"
              >
                Remove
              </button>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold text-[#14261a]/70 mb-1">Sensor Name</label>
              <input name="sensorName" defaultValue={s.sensorName} className="w-full min-h-[40px] border rounded px-2 py-1 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#14261a]/70 mb-1">Sensor ID</label>
              <input name="sensorId" defaultValue={s.sensorId} className="w-full min-h-[40px] border rounded px-2 py-1 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#14261a]/70 mb-1">Type</label>
              <select name="sensorType" defaultValue={s.sensorType} className="w-full min-h-[40px] border rounded px-2 py-1 text-sm">
                <option value="soil">Soil Moisture</option>
                <option value="temp">Temperature</option>
                <option value="humidity">Humidity</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-[#14261a]/70 mb-1">Status</label>
              <select name="status" defaultValue={s.status} className="w-full min-h-[40px] border rounded px-2 py-1 text-sm">
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-[#14261a]/70 mb-1">Associated Farm</label>
              <input name="associatedFarm" defaultValue={s.associatedFarm} className="w-full min-h-[40px] border rounded px-2 py-1 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#14261a]/70 mb-1">Location</label>
              <input name="sensorLocation" defaultValue={s.sensorLocation} className="w-full min-h-[40px] border rounded px-2 py-1 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#14261a]/70 mb-1">Install Date</label>
              <input name="installationDate" type="date" defaultValue={s.installationDate} className="w-full min-h-[40px] border rounded px-2 py-1 text-sm" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-[#14261a]/70 mb-1">Reading Value</label>
              <input name="readingValue" defaultValue={s.readingValue} placeholder="e.g. 45" className="w-full min-h-[40px] border rounded px-2 py-1 text-sm" />
            </div>
          </div>
        </div>
      ))}
      <div className="pt-4">
        <Button type="button" variant="outline" onClick={addSensor} className="w-full">
          Add Another Sensor
        </Button>
      </div>
      <Button type="submit" variant="primary" className="w-full mt-4">
        Register Sensors
      </Button>
    </form>
  );
}

import { Button } from "../ui/Button";
