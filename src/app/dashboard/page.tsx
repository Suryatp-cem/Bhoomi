"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LogOut, PlusCircle, Radio, Tractor } from "lucide-react";
import { Brand } from "@/components/Brand";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { SessionGuard } from "@/components/SessionGuard";
import { useI18n } from "@/lib/i18n";
import { clearAuth, getAuthUser } from "@/lib/demoAuth";

export default function DashboardPage() { return <SessionGuard><Dash /></SessionGuard>; }

function Dash() {
  const { t } = useI18n();
  const router = useRouter();
  const [data, setData] = useState<any>(null);
  const user = getAuthUser();

  useEffect(() => {
    const u = getAuthUser();
    if (u?.farmerId) fetch(`/api/me?farmerId=${u.farmerId}`).then(r=>r.json()).then(setData);
  }, []);

  const logout = () => { clearAuth(); router.replace("/"); };
  const farmer = data?.farmer;
  const farm = data?.farm;
  const sensors = data?.sensors || [];

  return (
    <div className="min-h-screen bg-[var(--cream)]">
      <header className="bg-[var(--forest)] text-white"><div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3">
        <Brand light href="/dashboard" />
        <div className="flex items-center gap-2"><LanguageSwitcher /><button onClick={logout} className="inline-flex items-center gap-2 rounded-xl border border-white/25 px-4 py-2.5 text-sm font-bold hover:bg-white/10 min-h-11"><LogOut size={16}/>{t.common.logout}</button></div>
      </div></header>
      <main className="mx-auto max-w-7xl px-4 py-8">
        <div className="card p-6">
          <h1 className="text-2xl font-black text-[var(--forest)] md:text-3xl">{t.dashboard.welcome}, {farmer?.name || user?.name || "Farmer"}</h1>
          <p className="mt-1 text-sm text-[var(--ink)]/70">{t.common.noFakeData}</p>
          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            <Stat label={t.dashboard.sensorCount} value={String(sensors.length)} icon={<Radio className="h-6 w-6"/>} />
            <Stat label={t.dashboard.farmDetails} value={farm ? "1" : "0"} icon={<Tractor className="h-6 w-6"/>} />
            <div className="flex flex-col gap-2"><Link href="/farm-registration" className="btn-outline justify-center"><PlusCircle size={18}/>{t.dashboard.addFarm}</Link><Link href="/sensor-registration" className="btn-primary justify-center"><PlusCircle size={18}/>{t.dashboard.registerSensor}</Link></div>
          </div>
        </div>
        <section className="mt-6 grid gap-6 lg:grid-cols-2">
          <div className="card p-6"><h2 className="text-xl font-black text-[var(--forest)]">{t.dashboard.farmDetails}</h2>
            {!farm ? <p className="mt-3 rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">{t.dashboard.noFarm}</p> : (
              <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-2">{[
                [t.farm.farmName,farm.farm_name],[t.farm.location,farm.farm_location],[t.farm.area,`${farm.farm_area} ${farm.area_unit}`],[t.farm.crop,farm.crop_name],[t.farm.soil,farm.soil_type],[t.farm.plantingDate,farm.planting_date],[t.farm.stage,farm.growth_stage],
              ].map(([k,v])=><div key={String(k)} className="rounded-lg bg-[var(--cream)] p-3"><dt className="font-bold text-[var(--forest)]">{k}</dt><dd>{String(v)}</dd></div>)}</dl>
            )}
          </div>
          <div className="card p-6"><h2 className="text-xl font-black text-[var(--forest)]">{t.dashboard.sensors}</h2>
            {sensors.length===0 ? <p className="mt-3 rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">{t.dashboard.noSensors}</p> : (
              <div className="mt-4 space-y-3">{sensors.map((s:any)=>(<div key={s.id} className="rounded-xl border border-[var(--leaf)]/15 p-4"><div className="flex items-start justify-between gap-2"><div><div className="font-bold">{s.sensor_name}</div><div className="text-sm text-[var(--ink)]/70">{s.sensor_id} · {s.sensor_type}</div></div><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${s.status==='active'?'bg-green-100 text-green-800':'bg-gray-100 text-gray-700'}`}>{s.status==='active'?t.sensor.active:t.sensor.inactive}</span></div><div className="mt-2 text-sm">{t.sensor.location}: {s.sensor_location} · {t.sensor.installDate}: {s.installation_date}</div></div>))}</div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
function Stat({ label, value, icon }: { label:string; value:string; icon: React.ReactNode }) { return <div className="rounded-2xl bg-[var(--leaf-light)] p-4 text-[var(--forest)]"><div className="flex items-center gap-2 font-bold"><span>{icon}</span><span className="text-sm">{label}</span></div><div className="mt-2 text-3xl font-black">{value}</div></div>; }
