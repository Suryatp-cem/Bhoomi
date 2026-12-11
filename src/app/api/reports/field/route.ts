export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { loadFieldReportData, renderFieldReportCsv, renderFieldReportPdf } from "@/lib/fieldReport";

function safeFilenameSlug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "farm"
  );
}

export async function GET(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) {
      return NextResponse.json({ ok: false, error: "Not authenticated." }, { status: 401 });
    }

    const url = new URL(req.url);
    const farmRecordId = Number(url.searchParams.get("farmRecordId"));
    if (!Number.isFinite(farmRecordId) || farmRecordId <= 0) {
      return NextResponse.json({ ok: false, error: "Valid farmRecordId query parameter is required." }, { status: 400 });
    }

    const rawFormat = (url.searchParams.get("format") || "pdf").trim().toLowerCase();
    if (rawFormat !== "pdf" && rawFormat !== "csv") {
      return NextResponse.json({ ok: false, error: "format must be 'pdf' or 'csv'." }, { status: 400 });
    }

    const rawDays = Number(url.searchParams.get("days"));
    const days = Number.isFinite(rawDays) && rawDays >= 1 ? Math.min(90, Math.round(rawDays)) : 7;

    const report = await loadFieldReportData(farmer.farmerId, farmRecordId, days);
    if (!report) {
      return NextResponse.json({ ok: false, error: "Farm record not found." }, { status: 404 });
    }

    const dateTag = new Date().toISOString().slice(0, 10);
    const slug = safeFilenameSlug(report.farm.farmName);
    const filename = `bhoomi-field-report-${slug}-${days}d-${dateTag}.${rawFormat}`;

    if (rawFormat === "csv") {
      const csv = renderFieldReportCsv(report);
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${filename}"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const pdfBytes = renderFieldReportPdf(report);
    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to generate field report." },
      { status: 500 }
    );
  }
}
